/* HTTP layer: routing, authentication, limits, security headers and static files. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { finished, pipeline } from 'node:stream/promises';
import { openDb } from './db.js';
import { createDelivery } from './deliver.js';
import { createMailer } from './mail.js';
import { HttpError, checkPassword, createAuth, hashPassword, limiter, newId, newTotpSecret, secret, sha } from './auth.js';
import { toIcs } from './calendar.js';
import { createChanges } from './changes.js';
import { createDomain } from './domain.js';
import { pullRequest, signed, taskKeys } from './github.js';
import { OauthError, createOauth } from './oauth.js';
import { createApi } from './api.js';
import { importKaneo } from './import-kaneo.js';
import { message, post } from './webhook.js';
import { fmtMb, mailsNotif } from '../src/core/constants.js';

const MB = 1024 * 1024;
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']+\.[^\s@<>"']+$/;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};
/* Files a browser may show in the app; everything else only downloads. */
const PREVIEW = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};
/* What gets smaller when compressed. */
const TEXT = /^(text\/|application\/(json|manifest)|image\/svg)/;
const gzip = promisify(zlib.gzip);
const takesGzip = req => /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(req.headers['accept-encoding'] || '');
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

async function readBody(req, max) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > max) throw new HttpError(413, `Too large: the limit is ${max / MB} MB`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
/* Writes a request body to `to`, which appears only once it is complete. Returns its size. */
async function saveBody(req, to, max) {
  const part = to + '.part';
  let n = 0;
  try {
    await pipeline(
      req,
      async function* (body) {
        for await (const c of body) {
          n += c.length;
          if (n <= max) yield c;
        }
        // Refused only once it is all read: a browser that is still sending would report a lost connection instead.
        if (n > max) throw new HttpError(413, `Too large: the limit is ${fmtMb(max / MB)} per file`);
      },
      fs.createWriteStream(part, { mode: 0o600, flush: true }),
    );
    fs.renameSync(part, to);
    return n;
  } catch (e) {
    fs.rmSync(part, { force: true });
    throw e;
  }
}
async function readJson(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Send application/json');
  try {
    const v = JSON.parse((await readBody(req, 5 * MB)).toString('utf8'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Expected a JSON object');
    return v;
  } catch (e) {
    throw e instanceof HttpError ? e : new HttpError(400, 'Invalid JSON');
  }
}
const cookieOf = req => /(?:^|;\s*)slate_session=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
const email = v => {
  if (typeof v !== 'string' || v.length > 254 || !EMAIL.test(v.trim())) throw new HttpError(400, 'Enter a valid email address');
  return v.trim().toLowerCase();
};

export function createApp({ dataDir, dist, appUrl = '', trustProxy = false, smtp }) {
  const db = openDb(dataDir);
  const auth = createAuth(db);
  const urlOf = (kind, key) => `${appUrl}/#${kind}/${key}`;
  const mailer = createMailer({ ...smtp, appUrl });
  if (mailer.problem) console.error(`Email is off. ${mailer.problem}`);
  /* What notifications say outside Slate. Leaves out tasks that were deleted, or that the member can't open any more. */
  const itemsOf = (m, notifs) =>
    notifs.flatMap(n => {
      const t = db.row('tasks', n.task);
      if (m.status !== 'active' || !t || t.deleted || !domain.canView(m, t.project)) return [];
      return {
        type: n.type,
        by: n.by && db.row('members', n.by).name,
        text: n.text,
        snippet: n.snippet,
        task: t.key,
        title: t.title,
        url: appUrl && urlOf('task', t.key),
      };
    });
  const lineOf = i => [i.by, i.by && i.text, i.task, i.title, !i.by && i.text].filter(Boolean).join(' ');
  const more = (all, shown) => (all.length > shown.length ? [`and ${all.length - shown.length} more`] : []);
  const kindOf = n => (n.type === 'update' ? (n.by ? 'status' : 'due') : n.type);
  const delivery = createDelivery(db, {
    webhook: {
      delay: 0,
      wants: m => !!m.webhook,
      async send(m, notifs) {
        const all = itemsOf(m, notifs);
        const items = all.slice(0, 20);
        const lines = items.map(i => [lineOf(i), i.url].filter(Boolean).join(' '));
        if (m.webhook && items.length) await post(m.webhook, message([...lines, ...more(all, items)], items), { lan: m.role === 'Owner' });
      },
    },
    email: {
      delay: 2 * 6e4, // so one message can tell about all that happens together, and nothing about what is read at once
      wants: (m, n) => mailer.on && mailsNotif(m.settings.notifPrefs, kindOf(n)),
      async send(m, notifs) {
        const all = itemsOf(
          m,
          notifs.filter(n => !n.read && mailsNotif(m.settings.notifPrefs, kindOf(n))),
        );
        if (!mailer.on || !all.length) return;
        const items = all.slice(0, 20);
        const ws = db.get('SELECT name FROM ws').name;
        await mailer.send(m, {
          subject: all.length === 1 ? lineOf(all[0]) : `${all.length} updates in ${ws}`,
          lines: [...items.map(i => ({ text: lineOf(i), url: i.url, note: i.snippet })), ...more(all, items)],
          foot: `You get this because of your notification settings in ${ws}. Change them: ${appUrl}/#settings/notifications`,
        });
      },
    },
  });
  const domain = createDomain(db, delivery.queue);
  /* Emails a one-time link. It is never stored: the database only knows its hash. Returns whether it was sent. */
  const mailLink = async (m, path, by) => {
    if (!mailer.on) return false;
    const ws = db.get('SELECT name FROM ws').name;
    const invited = m.status === 'invited';
    try {
      await mailer.send(m, {
        subject: invited ? `Join ${ws} on Slate` : `Choose a new password for ${ws}`,
        lines: [
          invited ? `${by ? `${by} invited you` : 'You are invited'} to ${ws}, a workspace on Slate.` : `Here is the link to choose a new password for ${ws}.`,
        ],
        button: { text: invited ? 'Join the workspace' : 'Choose a new password', url: appUrl + path },
        foot: `The link works once, for ${invited ? '7 days' : 'one day'}. ${invited ? "If you don't know the sender, ignore this message." : "If you didn't ask for this, ignore this message: your password stays the same."}`,
      });
      return true;
    } catch (e) {
      console.error(`Could not email a link: ${e.message}`);
      return false;
    }
  };
  const api = createApi(domain, urlOf);
  const changes = createChanges(domain);
  const oauth = createOauth(db);
  const appHost = appUrl && new URL(appUrl).host;
  const isSetUp = () => !!db.get('SELECT 1 FROM members');
  const setupCode = isSetUp() ? null : secret();
  const byIp = limiter(10, 15 * 6e4);
  const byEmail = limiter(100, 60 * 6e4);
  let importing = false;
  const byCode = limiter(10, 60 * 6e4);
  const byHook = limiter(10, 60 * 6e4);
  const forgotByIp = limiter(10, 15 * 6e4);
  const forgotByEmail = limiter(3, 60 * 6e4);
  const byApp = limiter(20, 60 * 6e4);
  const backup = () => {
    try {
      db.backup();
    } catch (e) {
      console.error('Backup failed:', e.message);
    }
  };
  backup();
  domain.remind();
  const hourly = setInterval(() => {
    db.purge();
    backup();
    domain.remind();
    changes.forget();
  }, 36e5).unref();

  const fresh = id => db.row('members', id);
  const secure = req => appUrl.startsWith('https:') || (trustProxy && req.headers['x-forwarded-proto'] === 'https');
  const ipOf = req => (trustProxy && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress || '';
  const setCookie = (req, res, token, maxAge) =>
    res.setHeader(
      'Set-Cookie',
      `slate_session=${token}; Path=/; HttpOnly; SameSite=Strict${secure(req) ? '; Secure' : ''}${maxAge == null ? '' : `; Max-Age=${maxAge}`}`,
    );
  const client = req => ({ ua: req.headers['user-agent'], ip: ipOf(req) });
  const signIn = (req, res, user, remember, how = 'ok') => {
    const s = auth.startSession(user.id, { ...client(req), remember });
    auth.logSignIn(user.email, how, client(req));
    db.update('members', user.id, { seen: Date.now() });
    setCookie(req, res, s.token, s.maxAge);
    return { ok: true };
  };
  const rowsFor = (user, r) => {
    const s = domain.state(fresh(user.id));
    return { v: r.v, used: s.ws.used, rows: r.touched.map(({ c, id }) => ({ c, id, row: s[c].find(x => x.id === id) || null })) };
  };

  const confirmPassword = async (user, pw) => {
    byIp.take('pw:' + user.id);
    if (!(await checkPassword(pw, user.pw))) throw new HttpError(400, 'Your current password is not correct');
    byIp.clear('pw:' + user.id);
  };
  const confirmCode = (user, code) => {
    byCode.take(user.id);
    if (!auth.useCode(user.id, code)) return false;
    byCode.clear(user.id);
    return true;
  };
  /* Whether `user` may help this member back into their account. */
  const canReset = (user, m) => domain.isAdmin(user) && m && m.status !== 'removed' && (m.role !== 'Owner' || user.role === 'Owner');

  /* Signed-in browser routes. API keys cannot reach these, so a leaked key can't change passwords or mint keys. */
  const session = {
    'GET /api/state': (req, { user, url }) => {
      const since = Number(url.searchParams.get('since')) || null;
      const v = domain.version();
      // `v` is what tabs opened before an update still send.
      return since === v || url.searchParams.get('v') === String(v) ? { v } : changes.since(user, since);
    },
    'POST /api/sync': async (req, { user }) => rowsFor(user, domain.apply(user, (await readJson(req)).ops)),
    'POST /api/files': async (req, { user, url }) => {
      const q = Object.fromEntries(url.searchParams);
      let max;
      try {
        ({ max } = domain.checkUpload(user, q, Number(req.headers['content-length']) || 0));
      } catch (e) {
        await finished(req.resume()).catch(() => {}); // see saveBody
        throw e;
      }
      const blob = newId('b');
      const bytes = await saveBody(req, db.filePath(blob), max);
      const size = bytes < 1024 ? `${bytes} B` : bytes < MB ? `${Math.round(bytes / 1024)} KB` : `${(bytes / MB).toFixed(1)} MB`;
      let r;
      try {
        const now = db.row('members', user.id); // access may have changed during a long upload
        if (now.status !== 'active') throw new HttpError(401, 'Sign in to continue');
        r = domain.upload(now, q, { blob, bytes, size });
      } catch (e) {
        fs.rmSync(db.filePath(blob), { force: true });
        throw e;
      }
      return rowsFor(user, r);
    },
    'POST /api/auth/logout': (req, { sid, res }) => {
      db.run('DELETE FROM sessions WHERE id = ?', sid);
      setCookie(req, res, '', 0);
      return { ok: true };
    },
    'POST /api/auth/password': async (req, { user, sid }) => {
      const b = await readJson(req);
      await confirmPassword(user, b.current);
      db.update('members', user.id, { pw: await hashPassword(b.password) });
      auth.revokeAll(user.id, sid);
      return { ok: true };
    },
    'POST /api/totp/new': (req, { user }) => {
      const key = newTotpSecret();
      return { secret: key, uri: `otpauth://totp/Slate:${encodeURIComponent(user.email)}?secret=${key}&issuer=Slate` };
    },
    'POST /api/totp': async (req, { user, sid }) => {
      const b = await readJson(req);
      await confirmPassword(user, b.password);
      if (fresh(user.id).totp) throw new HttpError(409, 'Two-factor sign-in is already on');
      const codes = auth.enableTotp(user.id, b.secret, b.code);
      auth.revokeAll(user.id, sid);
      return { codes };
    },
    'POST /api/totp/off': async (req, { user }) => {
      const b = await readJson(req);
      await confirmPassword(user, b.password);
      if (fresh(user.id).totp && !confirmCode(user, b.code)) throw new HttpError(400, 'That code is not correct, or it was already used');
      auth.disableTotp(user.id);
      return { ok: true };
    },
    'GET /api/account': (req, { user, sid }) => ({
      sessions: db
        .all('SELECT id, dev, ip, seen FROM sessions WHERE user = ? AND expires > ? ORDER BY seen DESC', user.id, Date.now())
        .map(s => ({ ...s, cur: s.id === sid })),
      keys: db.all('SELECT id, name, created, used, readonly, expires, client FROM api_keys WHERE user = ? ORDER BY created DESC', user.id),
      totp: !!user.totp,
      recovery: user.recovery.length,
      webhook: user.webhook,
      mail: { on: mailer.on, ...(domain.isAdmin(user) && { problem: mailer.problem, error: mailer.error }) },
      calendar: !!user.calendar,
      ...(domain.isAdmin(user) && {
        github: !!db.get('SELECT github FROM ws').github,
        signins: db.all('SELECT * FROM signins ORDER BY at DESC, rowid DESC LIMIT 200'),
      }),
    }),
    /* The consent page: without `allow` it only asks who is calling. */
    'POST /api/oauth/authorize': async (req, { user }) => {
      const { query, allow, readonly } = await readJson(req);
      if (!query || typeof query !== 'object') throw new HttpError(400, 'Malformed request');
      return typeof allow === 'boolean' ? { to: oauth.answer(user.id, query, allow, readonly === true, siteOf(req)) } : oauth.check(query);
    },
    'POST /api/github/secret': (req, { user }) => {
      if (!domain.isAdmin(user)) throw new HttpError(403, 'Only admins can connect GitHub');
      const github = secret();
      db.run('UPDATE ws SET github = ?', github);
      return { secret: github };
    },
    'DELETE /api/github/secret': (req, { user }) => {
      if (!domain.isAdmin(user)) throw new HttpError(403, 'Only admins can disconnect GitHub');
      db.run('UPDATE ws SET github = NULL');
      return { ok: true };
    },
    'POST /api/mail/test': async (req, { user }) => {
      if (!domain.isAdmin(user)) throw new HttpError(403, 'Only admins can test email');
      if (!mailer.on) throw new HttpError(400, 'Email is not set up on this server');
      byHook.take(user.id);
      try {
        await mailer.send(user, {
          subject: 'Email from Slate works',
          lines: ['Slate can send email from this server.'],
          foot: 'You asked for this test in Slate.',
        });
      } catch (e) {
        throw new HttpError(400, `The test message failed: ${e.message}`);
      }
      return { ok: true };
    },
    /* Saved only when a test message arrives. */
    'POST /api/webhook': async (req, { user }) => {
      const { url } = await readJson(req);
      if (typeof url !== 'string' || url.length > 2000 || !/^https?:$/.test(URL.canParse(url) && new URL(url).protocol))
        throw new HttpError(400, 'Enter an address that starts with https://');
      byHook.take(user.id);
      try {
        await post(url, message(['Slate will send your notifications here.'], []), { lan: user.role === 'Owner' });
      } catch (e) {
        throw new HttpError(400, `The test message failed: ${e.message}`);
      }
      db.update('members', user.id, { webhook: url });
      return { ok: true };
    },
    'DELETE /api/webhook': (req, { user }) => {
      db.update('members', user.id, { webhook: null });
      return { ok: true };
    },
    /* The address is the secret: calendar apps can't sign in. Making a new one ends the old one. */
    'POST /api/calendar': (req, { user }) => {
      const token = secret();
      db.update('members', user.id, { calendar: sha(token) });
      return { path: `/api/calendar/${token}.ics` };
    },
    'DELETE /api/calendar': (req, { user }) => {
      db.update('members', user.id, { calendar: null });
      return { ok: true };
    },
    'POST /api/keys': async (req, { user }) => {
      const { name, readonly = false, days = null } = await readJson(req);
      if (typeof name !== 'string' || !name.trim() || name.length > 80) throw new HttpError(400, 'Give the key a name');
      if (typeof readonly !== 'boolean') throw new HttpError(400, 'readonly must be true or false');
      if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 3650)) throw new HttpError(400, 'days must be between 1 and 3650, or null');
      return { key: auth.createKey(user.id, name.trim(), { readonly, days }) };
    },
    'DELETE /api/keys/:id': (req, { user, id }) => {
      db.run('DELETE FROM api_keys WHERE id = ? AND user = ?', id, user.id);
      return { ok: true };
    },
    // "others" signs out every session but this one.
    'DELETE /api/sessions/:id': (req, { user, sid, id }) => {
      if (id === 'others') db.run('DELETE FROM sessions WHERE user = ? AND id <> ?', user.id, sid);
      else db.run('DELETE FROM sessions WHERE id = ? AND user = ?', id, user.id);
      return { ok: true };
    },
    /* Owner only: imported projects start private to the owner. The Kaneo key is used for this request and not stored.
       shortcut: one long request, so a proxy that gives up after a minute hides the result of a big import; make it a job then. */
    'POST /api/import/kaneo': async (req, { user }) => {
      if (user.role !== 'Owner') throw new HttpError(403, 'Only the owner can import');
      const { url, key, apply = false, map = {}, tz } = await readJson(req);
      if (![url, key].every(x => typeof x === 'string' && x.trim())) throw new HttpError(400, 'Enter the address and an API key');
      if (typeof apply !== 'boolean' || !map || typeof map !== 'object') throw new HttpError(400, 'Malformed import');
      if (importing) throw new HttpError(409, 'An import is already running');
      importing = true;
      try {
        const r = await importKaneo({ db, url, key: key.trim(), apply, map, tz });
        return { ...r, notes: [...r.notes].map(([text, items]) => ({ text, n: items.length, items: items.slice(0, 10) })) };
      } catch (e) {
        throw new HttpError(400, e.message);
      } finally {
        importing = false;
      }
    },
    'POST /api/invites': async (req, { user }) => {
      const b = await readJson(req);
      if (!Array.isArray(b.emails) || !b.emails.length || b.emails.length > 50) throw new HttpError(400, 'Enter between 1 and 50 email addresses');
      const emails = [...new Set(b.emails.map(email))];
      const links = emails.map(e => {
        const m = domain.invite(user, { email: e, role: b.role || 'Member', team: b.team });
        return { m, path: `/#join/${auth.createLink(m.id, 7)}` };
      });
      return { links: await Promise.all(links.map(async ({ m, path }) => ({ id: m.id, email: m.email, path, sent: await mailLink(m, path, user.name) }))) };
    },
    'POST /api/members/:id/reset': async (req, { user, id }) => {
      const m = db.row('members', id);
      if (!canReset(user, m)) throw new HttpError(403, "You can't create a link for this person");
      const path = `/#join/${auth.createLink(id, m.status === 'invited' ? 7 : 1)}`;
      // A deactivated member has to get the link from the admin.
      return { path, sent: ['active', 'invited'].includes(m.status) && (await mailLink(m, path, user.name)) };
    },
    'DELETE /api/members/:id/totp': (req, { user, id }) => {
      // Not for yourself: that would skip the code.
      if (id === user.id || !canReset(user, db.row('members', id))) throw new HttpError(403, "You can't turn this off for this person");
      auth.disableTotp(id);
      return { ok: true };
    },
    'DELETE /api/members/:id': (req, { user, id }) => {
      domain.removeMember(user, id);
      return { ok: true };
    },
  };
  /* For programs, not browsers: no session, and OAuth has its own error format. */
  const siteOf = req => appUrl || `${secure(req) ? 'https' : 'http'}://${req.headers.host}`;
  const machine = {
    'GET /.well-known/oauth-protected-resource': req => oauth.resource(siteOf(req)),
    'GET /.well-known/oauth-protected-resource/mcp': req => oauth.resource(siteOf(req)),
    'GET /.well-known/oauth-authorization-server': req => oauth.server(siteOf(req)),
    'POST /oauth/register': async req => {
      byApp.take(ipOf(req));
      return oauth.register(await readJson(req));
    },
    'POST /oauth/token': async req => oauth.token(Object.fromEntries(new URLSearchParams((await readBody(req, MB)).toString('utf8')))),
    'POST /api/github': async req => {
      const { github } = db.get('SELECT github FROM ws') || {};
      const raw = await readBody(req, 5 * MB);
      if (!github || !signed(github, raw, req.headers['x-hub-signature-256'])) throw new HttpError(401, 'Wrong signature');
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Set the content type of the webhook to application/json');
      if (req.headers['x-github-event'] !== 'pull_request') return { ok: true };
      const e = JSON.parse(raw);
      const keys = taskKeys(e.pull_request);
      if (keys.length) domain.linkPr(pullRequest(e), keys);
      return { ok: true };
    },
  };

  const open = {
    'GET /api/auth/status': req => ({ setUp: isSetUp(), signedIn: !!auth.bySession(cookieOf(req)), mail: mailer.on }),
    'POST /api/auth/setup': async (req, { res }) => {
      const b = await readJson(req);
      if (isSetUp()) throw new HttpError(409, 'This workspace is already set up. Sign in instead.');
      if (typeof b.code !== 'string' || sha(b.code) !== sha(setupCode)) throw new HttpError(403, 'Open the setup link printed in the server log');
      return signIn(req, res, domain.setup({ name: b.name, email: email(b.email), pw: await hashPassword(b.password) }), true);
    },
    'POST /api/auth/login': async (req, { res }) => {
      const b = await readJson(req);
      const e = email(b.email);
      byIp.take(ipOf(req));
      byEmail.take(e);
      const m = db.get("SELECT * FROM members WHERE email = ? AND status = 'active'", e);
      if (!(await checkPassword(b.password, m?.pw))) {
        auth.logSignIn(e, 'password', client(req));
        throw new HttpError(401, 'That email and password do not match');
      }
      if (fresh(m.id).totp) {
        if (b.code === undefined) {
          auth.logSignIn(e, 'asked', client(req));
          return { totp: true };
        }
        if (!confirmCode(m, b.code)) {
          auth.logSignIn(e, 'code', client(req));
          throw new HttpError(401, 'That code is not correct, or it was already used');
        }
      }
      byIp.clear(ipOf(req));
      return signIn(req, res, m, b.remember !== false);
    },
    /* The answer is the same, and as fast, whether or not someone has that address. */
    'POST /api/auth/forgot': async req => {
      if (!mailer.on) throw new HttpError(400, 'Email is not set up on this server. Ask an admin for a reset link.');
      forgotByIp.take(ipOf(req));
      const e = email((await readJson(req)).email);
      setImmediate(() => {
        try {
          forgotByEmail.take(e); // nobody's mailbox gets flooded
          const m = db.get("SELECT * FROM members WHERE email = ? AND status IN ('active', 'invited')", e);
          if (m) mailLink(m, `/#join/${auth.createLink(m.id, m.status === 'invited' ? 7 : 1)}`);
        } catch (err) {
          console.error(`No reset link sent: ${err.message}`);
        }
      });
      return { ok: true };
    },
    'POST /api/auth/link': async req => {
      const m = auth.byLink((await readJson(req)).token);
      return { email: m.email, name: m.name, invited: m.status === 'invited', workspace: db.get('SELECT name FROM ws').name };
    },
    'POST /api/auth/join': async (req, { res }) => {
      const b = await readJson(req);
      const m = auth.byLink(b.token);
      const pw = await hashPassword(b.password);
      const set = { pw, status: 'active' };
      if (m.status === 'invited' && typeof b.name === 'string' && b.name.trim() && b.name.length <= 80) set.name = b.name.trim();
      db.tx(() => {
        auth.byLink(b.token); // still valid after hashing
        db.update('members', m.id, set);
        auth.revokeAll(m.id);
        db.run('UPDATE ws SET v = v + 1');
      });
      // A link replaces the password, not the second factor.
      if (fresh(m.id).totp) return { totp: true };
      return signIn(req, res, m, true, 'link');
    },
  };
  const match = (table, method, pathname) => {
    const exact = table[`${method} ${pathname}`];
    if (exact) return [exact];
    const parts = pathname.split('/');
    for (const [k, fn] of Object.entries(table)) {
      const want = k.split(' ')[1].split('/');
      if (!k.startsWith(method + ' ') || !k.includes(':id') || want.length !== parts.length) continue;
      if (want.every((w, i) => w === ':id' || w === parts[i])) return [fn, parts[want.indexOf(':id')]];
    }
    return [];
  };

  async function route(req, res, url) {
    const { pathname } = url;
    const { method } = req;
    const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization || '')?.[1];
    // Browsers always send Origin on cross-site writes; SameSite=Strict is the other half of the CSRF defence.
    if (method !== 'GET' && req.headers.origin) {
      const from = URL.canParse(req.headers.origin) ? new URL(req.headers.origin).host : '';
      if (from !== req.headers.host && from !== appHost) throw new HttpError(403, 'Cross-site request blocked');
    }
    const [programFn] = match(machine, method, pathname);
    if (programFn) {
      try {
        return { status: pathname === '/oauth/register' ? 201 : 200, body: await programFn(req) };
      } catch (e) {
        if (e instanceof OauthError) return { status: 400, body: { error: e.code, error_description: e.message } };
        throw e;
      }
    }
    const [openFn] = match(open, method, pathname);
    if (openFn) return { body: await openFn(req, { res, url }) };

    const feed = method === 'GET' && /^\/api\/calendar\/([\w-]+)\.ics$/.exec(pathname);
    if (feed) {
      const m = db.get("SELECT * FROM members WHERE calendar = ? AND status = 'active'", sha(feed[1]));
      if (!m) throw new HttpError(404, 'No such calendar');
      const site = appUrl || `http://${req.headers.host}`;
      return {
        raw: toIcs(`${db.get('SELECT name FROM ws').name} tasks`, domain.calendarOf(m), key => `${site}/#task/${key}`),
        type: 'text/calendar; charset=utf-8',
      };
    }

    const key = bearer && auth.byKey(bearer);
    // An app that was allowed to use MCP gets nothing else.
    const who = bearer ? (key?.client && pathname !== '/mcp' ? null : key) : pathname === '/mcp' ? null : auth.bySession(cookieOf(req));
    if (!who) {
      res.setHeader('WWW-Authenticate', pathname === '/mcp' ? `Bearer resource_metadata="${siteOf(req)}/.well-known/oauth-protected-resource/mcp"` : 'Bearer');
      throw new HttpError(
        401,
        pathname === '/mcp' || pathname.startsWith('/api/v1/') ? 'Send an API key: Authorization: Bearer slate_…' : 'Sign in to continue',
      );
    }
    if (pathname === '/mcp') {
      if (method !== 'POST') {
        res.setHeader('Allow', 'POST');
        throw new HttpError(405, 'This MCP server answers POST only');
      }
      const reply = api.mcp(who, await readJson(req));
      return reply ? { body: reply } : { status: 202 };
    }
    if (pathname.startsWith('/api/v1/')) {
      const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readJson(req) : {};
      return api.rest(who, method, pathname.slice(8).split('/').map(decodeURIComponent), url.searchParams, body);
    }
    const file = method === 'GET' && /^\/api\/files\/([\w-]+)$/.exec(pathname);
    if (file) {
      const f = domain.download(who.user, file[1]);
      const type = url.searchParams.has('inline') && PREVIEW[path.extname(f.name).toLowerCase()];
      // An SVG opened on its own could run scripts as this site.
      if (type && type !== 'application/pdf') res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      res.setHeader(
        'Content-Disposition',
        `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`,
      );
      if (f.path && !fs.existsSync(f.path)) throw new HttpError(404, 'This file is missing from the server. Restore it from a backup');
      return { raw: f.data, file: f.path, bytes: f.bytes, type: type || 'application/octet-stream' };
    }
    const [fn, id] = bearer ? [] : match(session, method, pathname);
    if (!fn) throw new HttpError(404, 'No such endpoint');
    return { body: await fn(req, { user: who.user, sid: who.session, id, res, url }) };
  }

  const packed = new Map(); // the app's own files, compressed. Their names change with their contents
  async function pack(file) {
    const data = await gzip(await fs.promises.readFile(file));
    if (file.startsWith(path.resolve(dist, 'assets') + path.sep)) packed.set(file, data);
    return data;
  }

  async function serveStatic(req, res, pathname) {
    const root = path.resolve(dist);
    let file;
    try {
      file = path.resolve(root, '.' + decodeURIComponent(pathname));
    } catch {
      file = root;
    }
    if (file !== root && !file.startsWith(root + path.sep)) file = root;
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) file = path.join(root, 'index.html');
    if (!fs.existsSync(file)) {
      res.writeHead(503, { 'Content-Type': 'text/plain' }).end('The app is not built yet. Run: npm run build');
      return;
    }
    const hashed = pathname.startsWith('/assets/');
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const small = TEXT.test(type) && takesGzip(req) && (packed.get(file) || (await pack(file)));
    res.writeHead(200, {
      'Content-Type': type,
      ...(TEXT.test(type) && { Vary: 'Accept-Encoding' }),
      ...(small && { 'Content-Encoding': 'gzip' }),
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Content-Security-Policy': CSP,
    });
    if (small) res.end(small);
    else fs.createReadStream(file).pipe(res);
  }

  async function handler(req, res, next) {
    let url;
    try {
      url = new URL(req.url, 'http://x');
    } catch {
      res.writeHead(400).end();
      return;
    }
    const isApi = url.pathname === '/mcp' || url.pathname.startsWith('/api/') || !!match(machine, req.method, url.pathname)[0];
    if (!isApi && next) return next();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (!isApi)
      return serveStatic(req, res, url.pathname).catch(e => {
        console.error(e);
        res.destroy();
      });
    res.setHeader('Cache-Control', 'no-store');
    try {
      const r = await route(req, res, url);
      if (r.file) {
        res.writeHead(200, { 'Content-Type': r.type, 'Content-Length': r.bytes });
        return await pipeline(fs.createReadStream(r.file), res).catch(() => res.destroy()); // the reader left
      }
      let out = r.raw || (r.body === undefined ? '' : JSON.stringify(r.body));
      if (!r.raw && out.length > 1024 && takesGzip(req)) {
        out = await gzip(out);
        res.setHeader('Content-Encoding', 'gzip');
      }
      if (!r.raw) res.setHeader('Vary', 'Accept-Encoding');
      res.writeHead(r.status || 200, { 'Content-Type': r.type || 'application/json' }).end(out);
    } catch (e) {
      const known = e instanceof HttpError;
      if (!known) console.error(e);
      if (res.headersSent) return res.destroy();
      if (!req.complete) res.setHeader('Connection', 'close');
      const message = known ? e.message : 'Something went wrong on the server';
      const status = known ? e.status : e instanceof URIError ? 400 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: message }));
    }
  }
  return {
    handler,
    remind: domain.remind,
    deliver: delivery.run,
    db,
    auth,
    setupPath: setupCode && `/#setup/${setupCode}`,
    close() {
      clearInterval(hourly);
      delivery.close();
      mailer.close();
      db.close();
    },
  };
}
