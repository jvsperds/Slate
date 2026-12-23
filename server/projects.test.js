/* What a project can set up for its own tasks. */
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { harness, op } from './harness.js';

const h = harness();
let owner, key;
before(async () => {
  await h.start();
  owner = await h.setup();
  key = (await owner.call('POST', '/api/keys', { name: 'k' })).body.key;
});
after(() => h.end());
const task = async id => (await owner.state()).tasks.find(t => t.id === id);
const ok = r => assert.equal(r.status, 200, r.text) ?? r.body;

test('columns: tasks follow their column when it moves, goes away or the project changes', async () => {
  const columns = [
    { id: 'todo', name: 'Next', status: 'todo' },
    { id: 'build', name: 'Building', status: 'progress' },
    { id: 'qa', name: 'QA', status: 'progress' },
    { id: 'done', name: 'Shipped', status: 'done' },
  ];
  ok(
    await owner.sync(
      op('projects', 'add', 'p1', { name: 'One' }),
      op('projects', 'add', 'p2', { name: 'Two' }),
      op('tasks', 'add', 'a', { project: 'p1', title: 'A', status: 'review' }),
      op('tasks', 'add', 'b', { project: 'p1', title: 'B', status: 'backlog' }),
      op('tasks', 'add', 'c', { project: 'p2', title: 'C', status: 'review' }),
    ),
  );
  ok(await owner.sync(op('projects', 'set', 'p1', { columns })));
  assert.deepEqual([(await task('a')).status, (await task('b')).status], ['progress', 'todo'], 'a status without a column goes to the nearest open one');

  ok(await owner.sync(op('tasks', 'set', 'a', { status: 'progress', col: 'qa' })));
  assert.ok((await owner.state()).activity.some(x => x.task === 'a' && x.extra === 'from Building to QA'));
  ok(await owner.sync(op('tasks', 'set', 'a', { status: 'done' }), op('tasks', 'set', 'c', { project: 'p1' })));
  assert.equal((await task('c')).status, 'progress', 'moving in takes a column that exists');
  assert.equal((await h.v1(key, 'GET', '/tasks/' + (await task('a')).key)).body.column, 'Shipped');

  ok(await owner.sync(op('tasks', 'set', 'a', { status: 'progress' })));
  assert.equal((await h.v1(key, 'GET', '/tasks/' + (await task('a')).key)).body.column, 'QA', 'reopening goes back to its column');
  ok(await owner.sync(op('projects', 'set', 'p1', { columns: columns.filter(c => c.id !== 'qa') })));
  assert.equal((await h.v1(key, 'GET', '/tasks/' + (await task('a')).key)).body.column, 'Building');

  const no = async cols => assert.equal((await owner.sync(op('projects', 'set', 'p1', { columns: cols }))).status, 400);
  await no(columns.filter(c => c.status !== 'done'));
  await no([...columns, { id: 'x', name: 'next', status: 'todo' }]);
  await no(columns.map(c => (c.id === 'build' ? { ...c, status: 'done' } : c)));
  await no([{ id: 'x', name: 'X', status: 'nope' }]);
});

test('columns: through the API', async () => {
  const columns = [
    { name: 'Ideas', status: 'backlog' },
    { name: 'Doing', status: 'progress' },
    { name: 'Testing', status: 'progress' },
    { name: 'Done', status: 'done' },
  ];
  const p = (await h.v1(key, 'POST', '/projects', { name: 'Api Board', columns })).body;
  const t = (await h.v1(key, 'POST', '/tasks', { project: p.key, title: 'T', column: 'testing' })).body;
  assert.deepEqual([t.status, t.column], ['progress', 'Testing']);
  assert.equal((await h.v1(key, 'PATCH', '/tasks/' + t.key, { column: 'Nope' })).status, 404);
  const renamed = (await h.v1(key, 'PATCH', '/projects/' + p.key, { columns: p.columns.map(c => (c.name === 'Testing' ? { ...c, name: 'QA' } : c)) })).body;
  assert.equal(renamed.columns[2].id, p.columns[2].id);
  assert.equal((await h.v1(key, 'GET', '/tasks/' + t.key)).body.column, 'QA');
  assert.equal((await h.v1(key, 'PATCH', '/tasks/' + t.key, { status: 'done' })).body.column, 'Done');
  assert.equal((await h.v1(key, 'PATCH', '/projects/' + p.key, { columns: [{ status: 'done' }] })).status, 400);
});
