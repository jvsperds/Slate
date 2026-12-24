/* Relations, phases that hold tasks, pages and the time list. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { after, before } from 'node:test';
import { openDb } from './db.js';
import { harness, op } from './harness.js';

const h = harness();
let owner, mate, key, mateKey;
before(async () => {
  await h.start();
  owner = await h.setup();
  mate = await h.join('Member', 'mate@example.com', 'Mate Member');
  key = (await owner.call('POST', '/api/keys', { name: 'k' })).body.key;
  mateKey = (await mate.call('POST', '/api/keys', { name: 'k' })).body.key;
  ok(
    await owner.sync(
      op('projects', 'add', 'p1', { name: 'One', key: 'ONE' }),
      op('projects', 'add', 'p2', { name: 'Two', key: 'TWO' }),
      op('projects', 'add', 'hid', { name: 'Hidden', key: 'HID', access: 'private' }),
      op('tasks', 'add', 'a', { project: 'p1', title: 'A' }),
      op('tasks', 'add', 'b', { project: 'p1', title: 'B' }),
      op('tasks', 'add', 'c', { project: 'p2', title: 'C' }),
      op('tasks', 'add', 's', { project: 'hid', title: 'Secret' }),
    ),
  );
});
after(() => h.end());
const ok = r => assert.equal(r.status, 200, r.text) ?? r.body;
const task = async id => (await owner.state()).tasks.find(t => t.id === id);
const api = (method, url, body, k = key) => h.v1(k, method, url, body);

test('relations show on both tasks and survive an undone deletion', async () => {
  const rels = [{ type: 'part', task: 'b' }, { type: 'relates', task: 'c' }]; // prettier-ignore
  ok(await owner.sync(op('tasks', 'set', 'a', { rels: [...rels, rels[0]], deps: ['b'] })));
  assert.deepEqual((await task('a')).rels, rels, 'without the repeated one');
  const b = (await api('GET', '/tasks/ONE-2')).body;
  assert.deepEqual([b.blocks, b.relations, b.related_from], [['ONE-1'], [], [{ type: 'part', task: 'ONE-1' }]]);

  const no = async (status, id, list) => assert.equal((await owner.sync(op('tasks', 'set', id, { rels: list }))).status, status);
  await no(400, 'a', [{ type: 'relates', task: 'a' }]);
  await no(400, 'b', [{ type: 'part', task: 'a' }]);
  await no(400, 'a', [{ type: 'nope', task: 'b' }]);
  await no(404, 'a', [{ type: 'relates', task: 'gone' }]);

  ok(await owner.sync(op('tasks', 'del', 'c')));
  assert.equal((await api('GET', '/tasks/ONE-1')).body.relations.length, 1);
  ok(await owner.sync(op('tasks', 'set', 'a', { title: 'A2', rels })));
  ok(await owner.sync(op('tasks', 'add', 'c', { project: 'p2', title: 'C' })));
  assert.deepEqual((await api('PATCH', '/tasks/ONE-1', { relations: [{ type: 'duplicates', task: 'TWO-1' }] })).body.relations, [
    { type: 'duplicates', task: 'TWO-1' },
  ]);
});

test('a relation to a task you cannot see is refused and not shown', async () => {
  assert.equal((await mate.sync(op('tasks', 'add', 'm', { project: 'p1', title: 'M', rels: [{ type: 'relates', task: 's' }] }))).status, 403);
  ok(await owner.sync(op('projects', 'set', 'p1', { members: [(await owner.state()).me, (await mate.state()).me] })));
  assert.equal((await mate.sync(op('tasks', 'add', 'm', { project: 'p1', title: 'M', rels: [{ type: 'relates', task: 's' }] }))).status, 404);
  ok(await owner.sync(op('tasks', 'set', 'b', { rels: [{ type: 'relates', task: 's' }] })));
  assert.equal((await api('GET', '/tasks/ONE-2')).body.relations.length, 1);
  assert.deepEqual((await api('GET', '/tasks/ONE-2', null, mateKey)).body.relations, []);
  ok(await mate.sync(op('tasks', 'set', 'b', { title: 'B2', rels: [{ type: 'relates', task: 's' }] })));
});

test('phases hold tasks of their own project', async () => {
  const p = (await api('PATCH', '/projects/ONE', { phases: [{ name: 'Beta', end: '2027-02-01', start: '2027-01-15' }, { name: 'GA', end: '2027-03-01' }] })).body; // prettier-ignore
  const [beta, ga] = p.phases;
  assert.ok(beta.id && ga.id && beta.id !== ga.id);
  assert.equal((await api('PATCH', '/tasks/ONE-1', { phase: 'beta' })).body.phase, 'Beta');
  assert.equal((await api('PATCH', '/tasks/ONE-1', { phase: 'Nope' })).status, 404);
  assert.equal((await api('PATCH', '/projects/ONE', { phases: [{ name: 'X', end: '2027-01-01', start: '2027-01-02' }] })).status, 400);

  // Sent without ids, by the API or an old tab: matched by name. A repeated name gets its own id.
  const next = (await api('PATCH', '/projects/ONE', { phases: [{ name: 'GA', end: '2027-04-01' }, { name: 'Beta', end: '2027-02-02' }, { name: 'Beta', end: '2027-05-01' }] })).body.phases; // prettier-ignore
  assert.deepEqual([next[0].id, next[1].id], [ga.id, beta.id]);
  assert.equal(new Set(next.map(m => m.id)).size, 3);

  ok(await owner.sync(op('projects', 'set', 'p1', { phases: [ga] })));
  assert.equal((await api('GET', '/tasks/ONE-1')).body.phase, null);
  ok(await owner.sync(op('projects', 'set', 'p1', { phases: [ga, beta] })));
  assert.equal((await api('GET', '/tasks/ONE-1')).body.phase, 'Beta', 'undo brings it back');
  ok(await owner.sync(op('tasks', 'set', 'b', { phase: 'unknown' })));
  assert.equal((await task('b')).phase, null);
  ok(await owner.sync(op('tasks', 'set', 'a', { project: 'p2' })));
  assert.equal((await task('a')).phase, null, 'it stays with the project');
  ok(await owner.sync(op('tasks', 'add', 'old', { project: 'p1', title: 'From an old tab', milestone: null })));
});

test('pages follow the access of their project', async () => {
  const g = (await api('POST', '/pages', { project: 'ONE', title: 'Spec', text: '# Goal\n\n<b>raw</b>' })).body;
  assert.deepEqual([g.project, g.created_by, g.text], ['ONE', 'Olive Owner', '# Goal\n\n<b>raw</b>']);
  assert.equal((await api('PATCH', '/pages/' + g.id, { title: 'Spec 2' }, mateKey)).body.text, g.text, 'only what is sent changes');
  assert.deepEqual([(await api('GET', '/pages?q=goal')).body.length, (await api('GET', '/pages?project=TWO')).body.length], [1, 0]);
  assert.equal((await mate.sync(op('pages', 'add', 'x', { project: 'p2', title: 'X' }))).status, 403, 'no edit access');
  ok(await owner.sync(op('pages', 'add', 'sec', { project: 'hid', title: 'Plan', body: '<p>x</p>' })));
  assert.equal((await api('GET', '/pages/sec', null, mateKey)).status, 404);
  assert.ok(!(await mate.state()).pages.some(x => x.id === 'sec'));
  assert.equal((await mate.sync(op('pages', 'set', 'sec', { title: 'Mine' }))).status, 404);

  ok(await owner.sync(op('pages', 'del', 'sec')));
  assert.equal((await api('GET', '/pages/sec')).status, 404);
  ok(await owner.sync(op('pages', 'add', 'sec', { project: 'hid', title: 'Plan', body: '<p>x</p>' })));
  ok(await owner.sync(op('projects', 'del', 'hid')));
  assert.ok(!(await owner.state()).pages.some(x => x.id === 'sec'));
});

test('the time list filters by day, project and person', async () => {
  ok(
    await owner.sync(
      op('times', 'add', 'e1', { task: 'b', date: '2027-01-04', mins: 30 }),
      op('times', 'add', 'e2', { task: 'c', date: '2027-01-05', mins: 60 }),
    ),
  );
  ok(await mate.sync(op('times', 'add', 'e3', { task: 'b', date: '2027-01-06', mins: 15 })));
  const mins = async q => (await api('GET', '/time?' + q)).body.minutes;
  assert.deepEqual([await mins(''), await mins('project=ONE'), await mins('member=me'), await mins('from=2027-01-05&to=2027-01-05')], [105, 45, 90, 60]);
  assert.deepEqual(
    (await api('GET', '/time')).body.entries.map(e => e.id),
    ['e3', 'e2', 'e1'],
  );
});

test('milestones of a database from before become phases, with an id', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-old-'));
  openDb(dir).close();
  const sql = new DatabaseSync(path.join(dir, 'slate.db'));
  const now = sql.prepare('PRAGMA user_version').get().user_version;
  sql.exec(`DROP TABLE deliveries; ALTER TABLE ws DROP COLUMN holidays; ALTER TABLE tasks DROP COLUMN lags; DROP TABLE pages; ALTER TABLE tasks DROP COLUMN rels; ALTER TABLE tasks DROP COLUMN phase; ALTER TABLE projects RENAME COLUMN phases TO milestones;
    PRAGMA user_version = ${now - 4}`);
  sql.exec(
    `INSERT INTO members (id, name, email, role, c, status, settings) VALUES ('m', 'M', 'm@x.co', 'Member', '', 'active', '{"views":{"p:b":{"group":"milestone"}}}')`,
  );
  const add = sql.prepare(
    `INSERT INTO projects (id, key, name, icon, color, status, team, members, perms, access, desc, milestones, archived) VALUES (?, ?, '', '', '', '', '', '[]', '{}', '', '', ?, 0)`,
  );
  add.run('a', 'A', '[]');
  add.run('b', 'B', '[{"name":"M “1”","date":"2027-01-01"},{"name":"N","date":"2027-02-01","start":"2027-01-20"}]');
  sql.close();
  const db = openDb(dir);
  assert.deepEqual(db.row('projects', 'a').phases, []);
  assert.deepEqual(db.row('projects', 'b').phases, [
    { id: 'ms0', name: 'M “1”', start: null, end: '2027-01-01' },
    { id: 'ms1', name: 'N', start: '2027-01-20', end: '2027-02-01' },
  ]);
  assert.equal(db.row('members', 'm').settings.views['p:b'].group, 'phase');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('finishing a child task is logged on its parent, without naming it in other projects', async () => {
  const part = [{ type: 'part', task: 'dad' }];
  ok(
    await owner.sync(
      op('projects', 'add', 'fam', { name: 'Family' }),
      op('projects', 'add', 'sec', { name: 'Secret', access: 'private' }),
      op('tasks', 'add', 'dad', { project: 'fam', title: 'Parent' }),
      op('tasks', 'add', 'kid', { project: 'fam', title: 'Kid', rels: part }),
      op('tasks', 'add', 'far', { project: 'sec', title: 'Hidden kid', rels: part }),
    ),
  );
  const log = async () => (await owner.state()).activity.filter(a => a.task === 'dad' && a.verb.includes('child')).map(a => [a.verb, a.extra]).reverse(); // prettier-ignore
  for (const [id, status] of [['kid', 'done'], ['kid', 'todo'], ['kid', 'progress'], ['far', 'done']]) ok(await owner.sync(op('tasks', 'set', id, { status }))); // prettier-ignore
  assert.deepEqual(await log(), [
    ['completed child task on', '“Kid”'],
    ['reopened child task on', '“Kid”'],
    ['completed child task on', ''],
  ]);
  assert.equal((await task('dad')).status, 'todo', 'the parent stays open');
});
