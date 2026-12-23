/* Following, reminders, webhooks and the calendar feed. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { harness, op } from './harness.js';
import { toIcs } from './calendar.js';
import { isInside } from './webhook.js';

const h = harness();
const got = [];
let owner, bea, me, beaId, hook, hookUrl;
let answer = 200;
const posted = async n => {
  for (let i = 0; i < 100 && got.length < n; i++) await new Promise(r => setTimeout(r, 20));
  return got.splice(0);
};
before(async () => {
  await h.start();
  owner = await h.setup();
  bea = await h.join('Member', 'bea@example.com', 'Bea Member');
  me = (await owner.state()).me;
  beaId = (await bea.state()).me;
  hook = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    if (answer === 200) got.push(JSON.parse(body));
    res.writeHead(answer, { Location: 'http://127.0.0.1:1/' }).end();
  });
  await new Promise(r => hook.listen(0, '127.0.0.1', r));
  hookUrl = `http://127.0.0.1:${hook.address().port}/x`;
  await owner.sync(op('projects', 'add', 'p1', { name: 'Web Site' }), op('tasks', 'add', 't1', { project: 'p1', title: 'Launch' }));
});
after(async () => {
  hook.close();
  await h.end();
});

test('followers hear about comments and status, until they stop or lose access', async () => {
  const news = async () => (await bea.state()).notifs.map(n => `${n.type} ${n.text}`);
  assert.equal((await bea.sync(op('tasks', 'set', 't1', { follow: true }))).status, 200, 'seeing a task is enough to follow it');
  assert.deepEqual([(await bea.state()).tasks[0].follow, (await owner.state()).tasks[0].follow], [true, false]);
  await owner.sync(op('comments', 'add', 'c1', { task: 't1', text: 'hello' }), op('tasks', 'set', 't1', { status: 'review' }));
  assert.deepEqual((await news()).sort(), ['comment commented on', 'update moved to Review']);
  await owner.sync(op('projects', 'set', 'p1', { access: 'private' }));
  await owner.sync(op('comments', 'add', 'c2', { task: 't1', text: 'secret' }));
  await owner.sync(op('projects', 'set', 'p1', { access: 'workspace' }));
  await bea.sync(op('tasks', 'set', 't1', { follow: false }));
  await owner.sync(op('comments', 'add', 'c3', { task: 't1', text: 'later' }));
  assert.ok(!(await bea.state()).notifs.some(n => ['later', 'secret'].includes(n.snippet)));
});

test('a webhook must answer before it is saved, then gets one message per change', async () => {
  const save = (who, url) => who.call('POST', '/api/webhook', { url });
  for (const bad of ['nope', 'file:///etc/passwd', 5]) assert.equal((await save(owner, bad)).status, 400);
  for (const url of [hookUrl, hookUrl.replace('127.0.0.1', 'localhost'), 'http://[::ffff:127.0.0.1]/'])
    assert.match((await save(bea, url)).body.error, /private network/, 'members cannot reach into the server’s network');
  for (answer of [500, 302]) assert.match((await save(owner, hookUrl)).body.error, new RegExp(answer));
  answer = 200;
  assert.equal((await owner.call('GET', '/api/account')).body.webhook, null);
  assert.equal((await save(owner, hookUrl)).status, 200);
  assert.equal((await posted(1)).length, 1);
  await owner.sync(op('projects', 'set', 'p1', { members: [me, beaId] }));
  await bea.sync(op('comments', 'add', 'c4', { task: 't1', text: 'hi' }), op('comments', 'add', 'c5', { task: 't1', text: '<!channel>' }));
  const [m, ...rest] = await posted(1);
  assert.equal(rest.length, 0);
  assert.equal(m.text, 'Bea Member commented on WS-1 Launch\nBea Member commented on WS-1 Launch');
  assert.deepEqual([m.content, m.allowed_mentions, m.items.length, m.items[0].snippet], [m.text, { parse: [] }, 2, 'hi']);
  assert.ok(!JSON.stringify((await bea.state()).members).includes(hookUrl));
});

test('reminders come once, in the morning, for open tasks only', async () => {
  const T = (id, o) => op('tasks', 'add', id, { project: 'p1', title: id, assignee: me, ...o });
  await owner.sync(
    op('members', 'set', me, { tz: 'America/Los_Angeles' }),
    T('tomorrow', { due: '2026-03-11' }),
    T('today', { due: '2026-03-10' }),
    T('late', { due: '2026-03-09' }),
    T('ancient', { due: '2026-01-01' }),
    T('later', { due: '2026-03-12' }),
    T('finished', { due: '2026-03-10', status: 'done' }),
    T('nobody', { due: '2026-03-10', assignee: null }),
  );
  got.length = 0;
  const sent = async when => {
    const before = new Set((await owner.state()).notifs.map(n => n.id));
    h.app.remind(Date.parse(when));
    return (await owner.state()).notifs.filter(n => !before.has(n.id)).map(n => `${n.task} ${n.text}`).sort(); // prettier-ignore
  };
  assert.deepEqual(await sent('2026-03-10T14:30:00Z'), [], '7:30 there');
  assert.deepEqual(await sent('2026-03-10T15:30:00Z'), ['late is overdue', 'today is due today', 'tomorrow is due tomorrow']);
  const [m] = await posted(1);
  assert.match(m.text, /^WS-\d+ late is overdue$/m);
  assert.deepEqual(await sent('2026-03-10T16:30:00Z'), []);
  assert.deepEqual(await sent('2026-03-11T16:30:00Z'), ['later is due tomorrow', 'today is overdue']);
  await owner.sync(op('user', 'set', 'me', { notifPrefs: { due: false } }));
  assert.deepEqual(await sent('2026-03-12T16:30:00Z'), []);
});

test('the calendar feed needs its secret address and shows only your open tasks', async () => {
  const make = async () => (await owner.call('POST', '/api/calendar', {})).body.path;
  const old = await make();
  const path = await make();
  assert.equal((await h.req('GET', old)).status, 404, 'a new address ends the old one');
  const r = await h.req('GET', path);
  assert.match(r.headers.get('content-type'), /^text\/calendar/);
  assert.match(r.text, /DTSTART;VALUE=DATE:20260311\r\nSUMMARY:WS-\d+ tomorrow\r\n/);
  assert.ok(!r.text.includes('finished') && !r.text.includes('nobody'));
  assert.ok(
    !Object.values(h.app.db.get('SELECT * FROM members WHERE id = ?', me)).join().includes(path.split('/').pop().slice(0, -4)),
    'stored only as a hash',
  );
  await owner.call('DELETE', '/api/calendar');
  assert.equal((await h.req('GET', path)).status, 404);
});

test('calendar text is escaped and folded; private addresses are recognised', () => {
  const ics = toIcs(
    'W',
    [{ id: 'a', key: 'A-1', title: 'x; y, z\\\nBEGIN:VEVENT ' + 'é'.repeat(60), due: '2026-01-02', updated: 0, projectName: 'P' }],
    k => k,
  );
  assert.ok(ics.includes('SUMMARY:A-1 x\\; y\\, z\\\\\\nBEGIN:VEVENT'));
  assert.ok(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
  assert.ok(ics.replace(/\r\n /g, '').includes('é'.repeat(60)));
  assert.deepEqual(['10.1.2.3', '172.31.0.1', '169.254.169.254', '::1', '::ffff:10.0.0.1', 'fd00::1', '8.8.8.8', '172.32.0.1', '2606:4700::1'].map(isInside), [true, true, true, true, true, true, false, false, false]); // prettier-ignore
});
