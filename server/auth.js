/* Passwords, sessions, API keys, invite/reset links and login throttling. */
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const DAY = 864e5;
const N = 2 ** 15,
  R = 8,
  P = 3;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const newId = p => p + crypto.randomBytes(9).toString('base64url');
export const secret = () => crypto.randomBytes(32).toString('base64url');
export const sha = s => crypto.createHash('sha256').update(s).digest('hex');

const derive = (pw, salt) => scrypt(pw.normalize('NFKC'), salt, 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
export async function hashPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10 || pw.length > 200 || !/[0-9\W_]/.test(pw))
    throw new HttpError(400, 'Use a password of at least 10 characters, including a number or symbol');
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64')}:${(await derive(pw, salt)).toString('base64')}`;
}
const DUMMY = `${Buffer.alloc(16).toString('base64')}:${Buffer.alloc(32).toString('base64')}`;
/* Unknown accounts still cost one hash, so response time does not reveal which emails exist. */
export async function checkPassword(pw, stored) {
  if (typeof pw !== 'string' || pw.length > 200) return false;
  const [salt, hash] = (stored || DUMMY).split(':').map(x => Buffer.from(x, 'base64'));
  return crypto.timingSafeEqual(await derive(pw, salt), hash) && !!stored;
}

/* shortcut: counters live in memory, fine for one process; move them to the database if the server ever runs as several. */
export function limiter(max, windowMs) {
  const hits = new Map();
  return {
    take(key) {
      const now = Date.now();
      if (hits.size > 10000) for (const [k, h] of hits) if (h.reset < now) hits.delete(k);
      let h = hits.get(key);
      if (!h || h.reset < now) hits.set(key, (h = { n: 0, reset: now + windowMs }));
      if (++h.n > max) throw new HttpError(429, `Too many attempts. Try again in ${Math.ceil((h.reset - now) / 6e4)} min.`);
    },
    clear: key => hits.delete(key),
  };
}

const device = ua => {
  const pick = list => list.find(([re]) => re.test(ua))?.[1];
  const os = pick([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS/, 'macOS'],
    [/Linux/, 'Linux'],
  ]);
  const browser = pick([
    [/Edg\//, 'Edge'],
    [/Firefox\//, 'Firefox'],
    [/Chrome\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ]);
  return [os || 'Unknown device', browser].filter(Boolean).join(' · ');
};

export function createAuth(db) {
  const active = "m.status = 'active'";
  return {
    startSession(user, { ua = '', ip = '', remember = true }) {
      const token = secret();
      const now = Date.now();
      const ttl = remember ? 30 * DAY : DAY;
      db.insert('sessions', { id: newId('se'), hash: sha(token), user, dev: device(ua), ip, created: now, seen: now, expires: now + ttl });
      return { token, maxAge: remember ? ttl / 1000 : null };
    },
    bySession(token) {
      const s =
        token && db.get(`SELECT s.* FROM sessions s JOIN members m ON m.id = s.user WHERE s.hash = ? AND s.expires > ? AND ${active}`, sha(token), Date.now());
      if (!s) return null;
      if (Date.now() - s.seen > 6e4) {
        db.update('sessions', s.id, { seen: Date.now() });
        db.update('members', s.user, { seen: Date.now() });
      }
      return { user: db.row('members', s.user), session: s.id };
    },
    byKey(key) {
      const k = key && db.get(`SELECT k.* FROM api_keys k JOIN members m ON m.id = k.user WHERE k.hash = ? AND ${active}`, sha(key));
      if (!k) return null;
      if (Date.now() - (k.used || 0) > 6e4) db.update('api_keys', k.id, { used: Date.now() });
      return { user: db.row('members', k.user) };
    },
    createKey(user, name) {
      const key = 'docket_' + secret();
      db.insert('api_keys', { id: newId('k'), hash: sha(key), user, name, created: Date.now() });
      return key;
    },
    /* One-time link that lets its holder set the account's password: an invite, or a reset. Making a new one voids the old. */
    createLink(user, days) {
      const token = secret();
      db.run('DELETE FROM tokens WHERE user = ?', user);
      db.insert('tokens', { hash: sha(token), user, expires: Date.now() + days * DAY });
      return token;
    },
    byLink(token) {
      const t = typeof token === 'string' && db.get('SELECT user FROM tokens WHERE hash = ? AND expires > ?', sha(token), Date.now());
      const user = t && db.row('members', t.user);
      if (!user || user.status === 'removed') throw new HttpError(400, 'This link has expired or was already used. Ask an admin for a new one.');
      return user;
    },
    revokeAll(user, exceptSession = '') {
      db.run('DELETE FROM sessions WHERE user = ? AND id <> ?', user, exceptSession);
      db.run('DELETE FROM tokens WHERE user = ?', user);
    },
  };
}
