/* Email: invites, password resets and notifications, against a small SMTP server. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { harness, op } from './harness.js';
import { createMailer } from './mail.js';
import { mailsNotif } from '../src/core/constants.js';

const h = harness();
const MIN = 6e4;
const box = [];
let refuse = false;
let smtp, owner, bea, me;
/* The parts of a message, with quoted-printable undone. */
const read = raw => {
  const body = raw.replace(/=\r\n/g, '').replace(/(=[0-9A-F]{2})+/g, x => Buffer.from(x.replace(/=/g, ''), 'hex').toString()); // prettier-ignore
  return {
    raw: body,
    to: /^To: (.*)$/m.exec(body)[1],
    subject: /^Subject: (.*)$/m.exec(body)[1],
    link: /https:\/\/slate\.test(\/#join\/[\w-]+)/.exec(body)?.[1],
  };
};
const mails = async n => {
  for (let i = 0; i < 150 && box.length < n; i++) await new Promise(r => setTimeout(r, 20));
  return box.splice(0).map(read);
};
before(async () => {
  smtp = net.createServer(c => {
    let buf = '';
    let data = false;
    c.on('error', () => {});
    c.write('220 test\r\n');
    c.on('data', d => {
      buf += d;
      for (;;) {
        const end = buf.indexOf(data ? '\r\n.\r\n' : '\r\n');
        if (end < 0) return;
        const part = buf.slice(0, end);
        buf = buf.slice(end + (data ? 5 : 2));
        if (data) {
          box.push(part);
          data = false;
          c.write('250 ok\r\n');
        } else if (/^DATA/i.test(part)) {
          data = true;
          c.write('354 go\r\n');
        } else c.write(refuse && /^MAIL/i.test(part) ? '451 later\r\n' : '250 ok\r\n');
      }
    });
  });
  await new Promise(r => smtp.listen(0, '127.0.0.1', r));
  await h.start({ appUrl: 'https://slate.test', smtp: { url: `smtp://127.0.0.1:${smtp.address().port}`, from: 'Slate <slate@slate.test>' } });
  owner = await h.setup();
  me = (await owner.state()).me;
});
after(async () => {
  await h.end();
  smtp.close();
});

test('invites are emailed, and the link in the message works', async () => {
  const { links } = (await owner.call('POST', '/api/invites', { emails: ['bea@example.com'], role: 'Member' })).body;
  assert.deepEqual([links[0].sent, links[0].email], [true, 'bea@example.com']);
  const [m] = await mails(1);
  assert.match(m.to, /bea@example\.com/);
  assert.equal(m.link, links[0].path);
  assert.match(m.raw, /Olive Owner invited you/);
  const r = await h.req('POST', '/api/auth/join', { token: m.link.split('/').pop(), name: 'Bea <b>', password: 'correct-horse-1' });
  assert.equal(r.status, 200);
  bea = h.client(r.headers.get('set-cookie').split(';')[0]);
  refuse = true;
  const failed = (await owner.call('POST', '/api/invites', { emails: ['cy@example.com'], role: 'Member' })).body.links[0];
  assert.ok(!failed.sent && failed.path, 'the link can still be passed on');
  assert.match((await owner.call('GET', '/api/account')).body.mail.error, /451/);
  assert.deepEqual((await bea.call('GET', '/api/account')).body.mail, { on: true }, 'only admins see what is wrong');
  refuse = false;
  assert.equal((await bea.call('POST', '/api/mail/test', {})).status, 403);
  assert.equal((await owner.call('POST', '/api/mail/test', {})).status, 200);
  assert.equal((await mails(1)).length, 1);
  assert.equal((await owner.call('GET', '/api/account')).body.mail.error, null);
});

test('a forgotten password: same answer for everyone, one link that works once, and a limit', async () => {
  const ask = email => h.req('POST', '/api/auth/forgot', { email }, { Host: 'evil.test' });
  const [known, unknown] = [await ask('BEA@example.com'), await ask('nobody@example.com')];
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  const [m, ...rest] = await mails(1);
  assert.equal(rest.length, 0);
  assert.ok(m.link && !m.raw.includes('evil.test'), 'the link never uses the address of the request');
  const token = m.link.split('/').pop();
  const use = () => h.req('POST', '/api/auth/join', { token, password: 'another-horse-2' });
  const r = await use();
  assert.equal(r.status, 200);
  assert.equal((await bea.state()).error, 'Sign in to continue', 'other sessions end');
  bea = h.client(r.headers.get('set-cookie').split(';')[0]);
  assert.equal((await use()).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await ask('bea@example.com')).status, 200);
  await new Promise(done => setTimeout(done, 300));
  assert.equal(box.splice(0).length, 2, 'three an hour');
});

test('notifications are grouped in one message, without what was read or is not wanted', async () => {
  const beaId = (await bea.state()).me;
  await owner.sync(op('projects', 'add', 'p1', { name: 'Web', members: [me, beaId] }));
  const add = (id, more) => op('tasks', 'add', id, { project: 'p1', title: `Task <i>${id}`, assignee: beaId, ...more });
  await owner.sync(
    add('t1'),
    add('t2'),
    op('comments', 'add', 'c1', { task: 't1', text: 'a comment' }),
    op('comments', 'add', 'c2', { task: 't2', text: 'hi @Bea <b>' }),
  );
  await h.app.deliver();
  assert.equal(box.length, 0, 'waits for what else happens');
  await h.app.deliver(Date.now() + 3 * MIN);
  const [m, ...rest] = await mails(1);
  assert.equal(rest.length, 0);
  assert.match(m.subject, /^3 updates in /);
  assert.ok(m.raw.includes('hi @Bea') && !m.raw.includes('a comment'), 'comments are off until chosen');
  assert.ok(m.raw.includes('&#60;i&#62;t1') && m.raw.includes('https://slate.test/#settings/notifications'));

  await owner.sync(add('t3'), add('t4'));
  const n = (await bea.state()).notifs.find(x => x.task === 't3');
  await bea.sync(op('notifs', 'set', n.id, { read: true }));
  await h.app.deliver(Date.now() + 3 * MIN);
  assert.match((await mails(1))[0].subject, /^Olive Owner assigned you \S+ Task <i>t4$/);

  await owner.sync(add('t5'));
  await owner.sync(op('projects', 'set', 'p1', { access: 'private', members: [me] }));
  await h.app.deliver(Date.now() + 3 * MIN);
  await owner.sync(op('projects', 'set', 'p1', { access: 'workspace', members: [me, beaId] }));
  await bea.sync(op('user', 'set', 'me', { notifPrefs: { mail_assign: false } }));
  await owner.sync(add('t6'));
  await h.app.deliver(Date.now() + 3 * MIN);
  await new Promise(done => setTimeout(done, 100));
  assert.equal(box.length, 0, 'nothing about a task that is out of reach, or once turned off');
  assert.deepEqual([mailsNotif({}, 'mention'), mailsNotif({}, 'status'), mailsNotif({ mail_status: true }, 'status'), mailsNotif({ assign: false, mail_assign: true }, 'assign')], [true, false, true, false]); // prettier-ignore
});

test('what could not be sent is tried again, also after a restart, and given up in the end', async () => {
  const waiting = () => h.app.db.all('SELECT channel, tries FROM deliveries');
  await bea.sync(op('user', 'set', 'me', { notifPrefs: {} }));
  const beaId = (await bea.state()).me;
  refuse = true;
  await owner.sync(op('tasks', 'add', 'r1', { project: 'p1', title: 'Again', assignee: beaId }));
  await h.app.deliver(Date.now() + 3 * MIN);
  assert.deepEqual(waiting().map(d => ({ ...d })), [{ channel: 'email', tries: 1 }]); // prettier-ignore
  await h.stop();
  await h.start({ appUrl: 'https://slate.test', smtp: { url: `smtp://127.0.0.1:${smtp.address().port}`, from: 'slate@slate.test' } });
  refuse = false;
  await h.app.deliver(Date.now() + 5 * MIN);
  assert.equal((await mails(1)).length, 1);
  assert.equal(waiting().length, 0);

  let answer = 500;
  let calls = 0;
  const hook = http.createServer((req, res) => (calls++, res.writeHead(answer).end()));
  await new Promise(r => hook.listen(0, '127.0.0.1', r));
  h.app.db.run('UPDATE members SET webhook = ? WHERE id = ?', `http://127.0.0.1:${hook.address().port}/`, me);
  await owner.sync(op('user', 'set', 'me', { notifPrefs: { mail_assign: false } }));
  await bea.sync(op('tasks', 'add', 'r2', { project: 'p1', title: 'Hook', assignee: me }));
  let now = Date.now();
  for (let i = 0; i < 8; i++) {
    await new Promise(done => setTimeout(done, 60));
    await h.app.deliver((now += 13 * 60 * MIN));
  }
  assert.deepEqual([calls, waiting().length], [6, 0], 'once, and five more times');
  hook.close();
});

test('wrong or missing settings turn email off and say why', async () => {
  const problem = o => createMailer({ url: 'smtp://mail.test', from: 'a@b.test', appUrl: 'https://s.test', ...o }).problem;
  assert.match(problem({ url: 'mail.test:587' }), /SMTP_URL/);
  assert.match(problem({ from: 'Slate' }), /SMTP_FROM/);
  assert.match(problem({ appUrl: '' }), /APP_URL/);
  assert.equal(problem({}), null);
  const none = createMailer({});
  assert.deepEqual([none.on, none.problem], [false, null]);
  // A password is never sent to a server that does not offer encryption.
  const m = createMailer({ url: `smtp://u:secret@127.0.0.1:${smtp.address().port}`, from: 'a@b.test', appUrl: 'https://s.test' });
  await assert.rejects(m.send({ name: 'A', email: 'a@b.test' }, { subject: 's', lines: ['x'], foot: 'f' }), e => !e.message.includes('secret'));
  m.close();
});
