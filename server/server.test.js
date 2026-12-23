import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from './db.js';
import { PW, cookieFrom, harness, op } from './harness.js';
import { nextDue } from '../src/core/constants.js';

const h = harness();
const { req, v1, client, join } = h;
let owner, bea, gus, ownerKey, beaKey;

before(async () => {
  await h.start();
  const code = h.app.setupPath.split('/').pop();
  const body = { name: 'Olive Owner', email: 'olive@example.com', password: PW };
  assert.equal((await req('POST', '/api/auth/setup', { ...body, code: 'guess' })).status, 403);
  assert.equal((await req('POST', '/api/auth/setup', { ...body, code, password: 'short' })).status, 400);
  const r = await req('POST', '/api/auth/setup', { ...body, code });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  h.owner = owner = client(cookieFrom(r));
  assert.equal((await req('POST', '/api/auth/setup', { ...body, code })).status, 409);
  const invited = (await owner.call('POST', '/api/invites', { emails: ['bea@example.com'], role: 'Member' })).body.links[0].path.split('/').pop();
  const useLink = () => req('POST', '/api/auth/join', { token: invited, name: 'Bea Member', password: PW });
  bea = client(cookieFrom(await useLink()));
  assert.equal((await useLink()).status, 400, 'links work once');
  gus = await join('Guest', 'gus@example.com', 'Gus Guest');
  ownerKey = (await owner.call('POST', '/api/keys', { name: 'agent' })).body.key;
  beaKey = (await bea.call('POST', '/api/keys', { name: 'agent' })).body.key;
  const add = await owner.sync(
    op('projects', 'add', 'p1', { name: 'Web Site' }),
    op('tasks', 'add', 't1', { project: 'p1', title: 'First', desc: '<b>x</b>' }),
  );
  assert.equal(add.status, 200, add.text);
  assert.equal(add.body.rows.find(r => r.id === 't1').row.key, 'WS-1');
});
after(() => h.end());

test('nothing is readable without signing in', async () => {
  for (const u of ['/api/state', '/api/v1/tasks', '/api/account', '/api/files/x']) assert.equal((await req('GET', u)).status, 401, u);
  assert.equal(
    (await req('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { Cookie: owner.cookie })).status,
    401,
    'MCP needs a key, not a cookie',
  );
  assert.equal((await v1('slate_nope', 'GET', '/me')).status, 401);
});

test('login: wrong password, unknown email and throttling', async () => {
  const login = (email, password) => req('POST', '/api/auth/login', { email, password });
  const [a, b] = [await login('olive@example.com', 'wrong-wrong-1'), await login('nobody@example.com', PW)];
  assert.deepEqual([a.status, a.text], [b.status, b.text], 'same answer whether or not the account exists');
  assert.equal(a.status, 401);
  assert.equal((await login('OLIVE@example.com', PW)).status, 200);
  const codes = await Promise.all(Array.from({ length: 11 }, async () => (await login('olive@example.com', 'x')).status));
  assert.equal(codes.filter(c => c === 429).length, 1);
});

test('cross-site writes and non-JSON bodies are refused', async () => {
  assert.equal((await owner.call('POST', '/api/sync', { ops: [] }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await req('POST', '/api/sync', Buffer.from('{}'), { Cookie: owner.cookie })).status, 415);
  assert.equal((await owner.call('POST', '/api/sync', { ops: [] }, { Origin: h.base })).status, 200);
});

test('data, sessions and keys survive a restart', async () => {
  await h.stop();
  await h.start();
  assert.equal(h.app.setupPath, null);
  assert.ok((await owner.state()).tasks.some(t => t.id === 't1'));
  assert.equal((await v1(ownerKey, 'GET', '/me')).body.email, 'olive@example.com');
  const raw = fs.readFileSync(path.join(h.dataDir, 'slate.db'), 'latin1') + fs.readFileSync(path.join(h.dataDir, 'slate.db-wal'), 'latin1');
  for (const s of [PW, ownerKey, owner.cookie.split('=')[1]]) assert.ok(!raw.includes(s), 'secrets are stored only as hashes');
});

test('edits to different fields merge, and bad values are rejected as a whole batch', async () => {
  await owner.sync(op('tasks', 'set', 't1', { title: 'Renamed' }));
  await bea.sync(op('projects', 'set', 'p1', { fav: true }));
  await owner.sync(op('tasks', 'set', 't1', { priority: 'high' }));
  const t = (await owner.state()).tasks.find(x => x.id === 't1');
  assert.deepEqual([t.title, t.priority], ['Renamed', 'high']);
  assert.equal((await owner.state()).projects[0].fav, false, 'favourites are per person');
  for (const set of [
    { status: 'x"><script>' },
    { due: '2026-02-31' },
    { labels: ['nope'] },
    { subtasks: [{ id: 's1', title: 'a', done: true, constructor: 1 }] },
    { hack: 1 },
  ]) {
    const r = await owner.sync(op('tasks', 'set', 't1', { title: 'Must not stick' }), op('tasks', 'set', 't1', set));
    assert.equal(r.status, 400, JSON.stringify(set));
  }
  assert.equal((await owner.sync(op('projects', 'set', 'p1', { icon: '"><img src=x onerror=1>' }))).status, 400);
  assert.equal((await owner.state()).tasks.find(x => x.id === 't1').title, 'Renamed');
});

test('project access is enforced on every route', async () => {
  const tid = 't1';
  assert.ok(
    (await bea.state()).tasks.some(t => t.id === tid),
    'workspace projects are visible to members',
  );
  assert.equal((await bea.sync(op('tasks', 'set', tid, { title: 'no' }))).status, 403, 'but not editable until added');
  assert.equal((await bea.sync(op('comments', 'add', 'c-bea', { task: tid, text: 'hi @Olive Owner' }))).status, 200);
  assert.ok((await owner.state()).notifs.some(n => n.type === 'mention' && n.task === tid));
  assert.equal((await gus.state()).projects.length, 0, 'guests see only projects they are added to');
  assert.equal((await gus.sync(op('projects', 'add', 'pg', { name: 'Mine' }))).status, 403);

  await owner.sync(op('projects', 'set', 'p1', { access: 'private' }));
  const s = await bea.state();
  assert.deepEqual([s.projects.length, s.tasks.length, s.comments.length, s.activity.length], [0, 0, 0, 0]);
  for (const r of [
    await v1(beaKey, 'GET', '/tasks/WS-1'),
    await bea.sync(op('tasks', 'set', tid, { title: 'no' })),
    await bea.sync(op('comments', 'add', 'c9', { task: tid, text: 'x' })),
  ])
    assert.equal(r.status, 404);
  const ids = (await owner.state()).members;
  await owner.sync(op('projects', 'set', 'p1', { access: 'workspace', members: [ids[0].id, ids[1].id] }));
  assert.equal((await bea.sync(op('tasks', 'set', tid, { estimate: '2h' }))).status, 200);
  assert.equal((await bea.sync(op('projects', 'del', 'p1'))).status, 403);
  assert.equal((await bea.sync(op('projects', 'set', 'p1', { perms: { [ids[1].id]: 'Full access' } }))).status, 403, 'no self-promotion');
  assert.equal((await bea.sync(op('members', 'set', ids[1].id, { role: 'Admin' }))).status, 403);
  assert.equal((await owner.sync(op('members', 'set', ids[1].id, { role: 'Owner' }))).status, 400);
  assert.equal((await bea.call('POST', '/api/invites', { emails: ['x@example.com'] })).status, 403);
  assert.equal((await bea.call('POST', `/api/members/${ids[0].id}/reset`)).status, 403);
});

test("nobody can write in another person's name", async () => {
  await bea.sync(op('comments', 'add', 'c-forge', { task: 't1', text: 'mine', by: 'someone', at: 1 }));
  const s = await owner.state();
  const c = s.comments.find(x => x.id === 'c-forge');
  assert.equal(c.by, s.members[1].id);
  await bea.sync(op('comments', 'set', 'c-forge', { re: { '👍': [s.members[0].id, s.members[1].id] } }));
  assert.deepEqual((await owner.state()).comments.find(x => x.id === 'c-forge').re, { '👍': [s.members[1].id] });
  assert.equal((await owner.sync(op('comments', 'set', 'c-forge', { text: 'edited' }))).status, 403);
});

test('files: upload, download as attachment, access check, survive undo of a project delete', async () => {
  const up = await owner.call('POST', '/api/files?project=p1&task=t1&type=code&name=' + encodeURIComponent('a "b".html'), Buffer.from('<script>1</script>'));
  assert.equal(up.status, 200, up.text);
  const f = up.body.rows.find(r => r.c === 'files').row;
  const d = await owner.call('GET', '/api/files/' + f.id);
  assert.equal(d.text, '<script>1</script>');
  assert.match(d.headers.get('content-disposition'), /^attachment/);
  assert.equal((await gus.call('GET', '/api/files/' + f.id)).status, 404);

  const s = await owner.state();
  const del = await owner.sync(
    op('projects', 'del', 'p1'),
    ...s.tasks.map(t => op('tasks', 'del', t.id)),
    ...s.comments.map(c => op('comments', 'del', c.id)),
    op('files', 'del', f.id),
  );
  assert.equal(del.status, 200, del.text);
  assert.equal((await owner.state()).tasks.length, 0);
  const undo = await owner.sync(...['projects', 'tasks', 'comments', 'files'].flatMap(c => s[c].map(({ id, ...set }) => op(c, 'add', id, set))));
  assert.equal(undo.status, 200, undo.text);
  const back = await owner.state();
  assert.deepEqual(back.comments, s.comments, 'authors and dates are kept');
  assert.equal(back.tasks.find(t => t.id === 't1').attachments.length, 1);
});

test('files: images and PDFs can be shown in the app, nothing else', async () => {
  const put = async (name, type) =>
    (await owner.call('POST', `/api/files?project=p1&type=${type}&name=${name}`, Buffer.from('x'))).body.rows.find(r => r.c === 'files').id;
  const get = async (id, q = '?inline') => {
    const { headers } = await owner.call('GET', `/api/files/${id}${q}`);
    return [headers.get('content-disposition').split(';')[0], headers.get('content-type'), !!headers.get('content-security-policy')?.includes('sandbox')];
  };
  const svg = await put('a.SVG', 'img');
  assert.deepEqual(await get(svg), ['inline', 'image/svg+xml', true]);
  assert.deepEqual(await get(svg, ''), ['attachment', 'application/octet-stream', false]);
  assert.deepEqual(await get(await put('a.pdf', 'pdf')), ['inline', 'application/pdf', false]);
  assert.deepEqual(await get(await put('a.html', 'img')), ['attachment', 'application/octet-stream', false]);
});

test('comments can be edited by their author, and new mentions are told', async () => {
  const c = (await v1(beaKey, 'POST', '/tasks/WS-1/comments', { text: 'one' })).body;
  const mentions = async () => (await owner.state()).notifs.filter(n => n.type === 'mention').length;
  const n = await mentions();
  assert.equal((await v1(ownerKey, 'PATCH', `/comments/${c.id}`, { text: 'no' })).status, 403);
  assert.equal((await v1(beaKey, 'PATCH', `/comments/${c.id}`, { text: 'hi @Olive Owner' })).body.text, 'hi @Olive Owner');
  await bea.sync(op('comments', 'set', c.id, { text: 'hello @Olive Owner', edited: 1 }));
  assert.equal(await mentions(), n + 1, 'once, not on every edit');
  const row = (await owner.state()).comments.find(x => x.id === c.id);
  assert.ok(row.text === 'hello @Olive Owner' && row.edited > 1);
  await bea.sync(op('comments', 'del', c.id));
});

test('labels: old ones keep working, people add their own, admins manage them', async () => {
  assert.equal((await owner.state()).labels.length, 8);
  await owner.sync(op('tasks', 'set', 't1', { labels: ['bug'] }));
  assert.equal((await gus.sync(op('labels', 'add', 'lg', { name: 'Guest' }))).status, 403);
  assert.equal((await bea.sync(op('labels', 'add', 'lx', { name: ' BUG ' }))).status, 400, 'names are unique');
  assert.equal((await bea.sync(op('labels', 'add', 'lx', { name: 'X', color: 'red;x' }))).status, 400);
  const add = op('labels', 'add', 'lx', { name: ' Printing ', color: 'teal' });
  assert.equal((await bea.sync(add, op('tasks', 'set', 't1', { labels: ['bug', 'lx', 'lx'] }))).status, 200);
  assert.equal((await bea.sync(add)).status, 200, 'a retried request is not an edit');
  assert.equal((await bea.sync(op('labels', 'set', 'lx', { name: 'Mine' }))).status, 403);
  assert.equal((await bea.sync(op('labels', 'del', 'lx'))).status, 403);
  const t1 = async () => (await owner.state()).tasks.find(t => t.id === 't1').labels;
  assert.deepEqual(await t1(), ['bug', 'lx']);

  const del = await owner.sync(op('labels', 'del', 'lx'));
  assert.deepEqual(del.body.rows.find(r => r.id === 't1').row.labels, ['bug'], 'the reply already shows the task without it');
  assert.equal((await owner.sync(op('labels', 'add', 'lx', { name: 'Printing', color: 'teal' }))).status, 200);
  assert.deepEqual(await t1(), ['bug', 'lx'], 'undo puts it back on its tasks');
  await owner.sync(op('labels', 'del', 'lx'));
  assert.equal((await bea.sync(op('tasks', 'set', 't1', { labels: ['bug', 'lx', 'qa'] }))).status, 200, 'someone who has not heard yet');
  assert.deepEqual(await t1(), ['bug', 'qa']);

  await owner.sync(op('labels', 'add', 'ly', { name: 'Old' }), op('tasks', 'set', 't1', { labels: ['bug', 'ly'] }));
  await owner.sync(op('labels', 'del', 'ly'));
  h.app.db.purge(Date.now() + 1000);
  assert.equal(h.app.db.row('tasks', 't1').labels.join(), 'bug', 'purging a label clears it from stored tasks');

  const made = await v1(beaKey, 'POST', '/labels', { name: 'Front desk' });
  assert.deepEqual([made.status, made.body.color], [201, 'gray']);
  const t = await v1(ownerKey, 'PATCH', '/tasks/WS-1', { labels: ['front DESK', 'bug'] });
  assert.deepEqual(t.body.labels, ['Front desk', 'Bug']);
  assert.equal((await v1(ownerKey, 'GET', '/tasks?label=front%20desk')).body.total, 1);
  assert.equal((await v1(ownerKey, 'PATCH', '/tasks/WS-1', { labels: ['nope'] })).status, 404);
  assert.equal((await v1(beaKey, 'PATCH', '/labels/Front%20desk', { name: 'Lobby' })).status, 403);
  assert.equal((await v1(ownerKey, 'PATCH', '/labels/Front%20desk', { name: 'Lobby', color: 'rose' })).body.name, 'Lobby');
  assert.equal((await v1(ownerKey, 'DELETE', '/labels/lobby')).status, 200);
  assert.deepEqual((await v1(ownerKey, 'GET', '/tasks/WS-1')).body.labels, ['Bug']);
});

test('time is logged as yourself, checked, and leaves with its task', async () => {
  const mate = await join('Member', 'tim@example.com', 'Tim');
  const add = (id, set) => op('times', 'add', id, { task: 'tt', date: '2026-01-05', mins: 90, ...set });
  assert.equal(
    (
      await owner.sync(
        op('projects', 'add', 'pt', { name: 'Timed' }),
        op('tasks', 'add', 'tt', { project: 'pt', title: 'Timed' }),
        add('e1', { by: 'someone' }),
      )
    ).status,
    200,
  );
  const mine = (await owner.state()).times.find(e => e.id === 'e1');
  assert.deepEqual([mine.by, mine.mins], [(await owner.state()).me, 90]);
  for (const bad of [{ mins: 0 }, { mins: 1.5 }, { mins: '90' }, { mins: 10001 }, { date: 'soon' }])
    assert.equal((await owner.sync(add('e2', bad))).status, 400);
  assert.equal((await owner.sync(add('e2', { task: 'nope' }))).status, 404);
  assert.equal((await mate.sync(op('times', 'set', 'e1', { mins: 5 }))).status, 403, 'not your entry');
  assert.equal((await mate.sync(op('times', 'del', 'e1'))).status, 403);
  const key = (await v1(ownerKey, 'GET', '/projects')).body.find(p => p.name === 'Timed').key + '-1';
  const made = (await v1(ownerKey, 'POST', `/tasks/${key}/time`, { minutes: 30, note: 'Calls' })).body;
  assert.deepEqual((await v1(ownerKey, 'GET', `/tasks/${key}`)).body.time.map(e => e.minutes).sort(), [30, 90]);
  assert.equal((await v1(ownerKey, 'DELETE', `/time/${made.id}`)).status, 200);
  await owner.sync(op('projects', 'set', 'pt', { access: 'private' }));
  assert.ok(!(await mate.state()).times.some(e => e.id === 'e1'), 'a private project hides its time');
  await owner.sync(op('tasks', 'del', 'tt'));
  assert.ok(!(await owner.state()).times.some(e => e.id === 'e1'));
});

test('completing a repeating task schedules the next one', async () => {
  await owner.sync(op('tasks', 'add', 'tr', { project: 'p1', title: 'Report', due: '2027-01-31', start: '2027-01-29', recur: 'Monthly' }));
  await owner.sync(op('tasks', 'set', 'tr', { status: 'done' }));
  const n = (await owner.state()).tasks.find(t => t.title === 'Report' && t.id !== 'tr');
  assert.deepEqual([n.due, n.start, n.status], ['2027-02-28', '2027-02-26', 'todo']);
  assert.equal(nextDue('2026-12-28', 'Weekly'), '2027-01-04');
});

test('REST: task lifecycle by key', async () => {
  const c = await v1(ownerKey, 'POST', '/tasks', {
    project: 'ws',
    title: 'API <task>',
    description: 'a < b\n\nsecond',
    assignee: 'me',
    subtasks: [{ title: 'one' }],
  });
  assert.equal(c.status, 201, c.text);
  const { key } = c.body;
  assert.equal(c.body.description, 'a < b\n\nsecond');
  const u = await v1(ownerKey, 'PATCH', `/tasks/${key}`, { status: 'done', subtasks: [{ id: c.body.subtasks[0].id, title: 'one', done: true }] });
  assert.deepEqual([u.body.status, u.body.subtasks[0].done], ['done', true]);
  assert.equal((await v1(ownerKey, 'POST', `/tasks/${key}/comments`, { text: 'done' })).status, 201);
  assert.equal((await v1(ownerKey, 'GET', `/tasks/${key}`)).body.comments[0].text, 'done');
  assert.equal((await v1(ownerKey, 'GET', '/tasks?q=api&status=done&limit=5')).body.total, 1);
  assert.equal((await v1(ownerKey, 'GET', '/tasks?status=bogus')).status, 400);
  assert.equal((await v1(ownerKey, 'PATCH', `/tasks/${key}`, { nope: 1 })).status, 400);
  assert.equal((await v1(ownerKey, 'DELETE', `/tasks/${key}`)).status, 200);
  assert.equal((await v1(ownerKey, 'GET', `/tasks/${key}`)).status, 404);
  const store = await v1(ownerKey, 'POST', '/projects', { name: 'Web Store', milestones: [{ name: 'Beta', date: '2027-01-05' }] });
  assert.deepEqual([store.body.key, store.body.milestones[0].name], ['WS2', 'Beta']);
  await owner.sync(op('tasks', 'set', 't1', { desc: '<h4>Plan</h4><ul><li><b>Bold</b> <a href="https://e.com" target="_blank">x</a></li></ul>' }));
  assert.equal((await v1(ownerKey, 'GET', '/tasks/WS-1')).body.description, '#### Plan\n- **Bold** [x](https://e.com)');
  assert.equal((await req('POST', '/api/keys', { name: 'x' }, { Authorization: `Bearer ${ownerKey}` })).status, 404, 'keys cannot mint keys');
});

test('MCP: handshake, tool list, calls and errors', async () => {
  const rpc = (method, params, extra = { id: 1 }) => req('POST', '/mcp', { jsonrpc: '2.0', method, params, ...extra }, { Authorization: `Bearer ${ownerKey}` });
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).body.result.protocolVersion, '2025-06-18');
  assert.equal((await rpc('notifications/initialized', {}, {})).status, 202);
  const { tools } = (await rpc('tools/list')).body.result;
  assert.ok(tools.length >= 15 && tools.every(t => t.inputSchema.type === 'object'));
  const made = await rpc('tools/call', { name: 'create_task', arguments: { project: 'WS', title: 'From an agent' } });
  assert.match(made.body.result.content[0].text, /"key": "WS-\d+"/);
  const bad = await rpc('tools/call', { name: 'get_task', arguments: { task: 'WS-999' } });
  assert.equal(bad.body.result.isError, true);
  assert.equal((await rpc('tools/call', { name: 'nope' })).body.error.code, -32602);
  assert.equal((await rpc('nope')).body.error.code, -32601);
});

test('password change and member removal end other access at once', async () => {
  const other = await join('Member', 'cal@example.com', 'Cal');
  const key = (await other.call('POST', '/api/keys', { name: 'k' })).body.key;
  assert.equal((await other.call('POST', '/api/auth/password', { current: 'wrong-wrong-1', password: 'another-pass-2' })).status, 400);
  assert.equal((await other.call('POST', '/api/auth/password', { current: PW, password: 'another-pass-2' })).status, 200);
  const cal = (await owner.state()).members.find(m => m.email === 'cal@example.com');
  assert.equal((await owner.call('DELETE', `/api/members/${cal.id}`)).status, 200);
  assert.equal((await other.call('GET', '/api/state')).status, 401);
  assert.equal((await v1(key, 'GET', '/me')).status, 401);
  assert.equal((await owner.call('DELETE', `/api/members/${(await owner.state()).me}`)).status, 403);
});

test('a database from before the rename is picked up with its last writes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-old-'));
  const live = openDb(dir);
  live.insert('ws', { id: 1, name: 'Kept', c: 'blue', v: 1 });
  // Copied while open, so the row is still only in the WAL, as after a crash.
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-old-'));
  for (const s of ['', '-wal']) fs.copyFileSync(path.join(dir, 'slate.db' + s), path.join(old, 'docket.db' + s));
  live.close();
  const db = openDb(old);
  assert.equal(db.get('SELECT name FROM ws').name, 'Kept');
  db.close();
  assert.deepEqual(fs.readdirSync(old), ['files', 'slate.db']);
  for (const d of [dir, old]) fs.rmSync(d, { recursive: true });
});
