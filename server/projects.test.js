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

test('fields: values are checked, merged and kept when a field goes away', async () => {
  const fields = [
    { id: 'txt', name: 'Client', type: 'text' },
    { id: 'num', name: 'Budget', type: 'number' },
    { id: 'day', name: 'Launch', type: 'date' },
    { id: 'one', name: 'Stage', type: 'select', options: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] }, // prettier-ignore
    { id: 'few', name: 'Platforms', type: 'multi', options: [{ id: 'w', name: 'Web' }, { id: 'i', name: 'iOS' }] }, // prettier-ignore
    { id: 'chk', name: 'Billable', type: 'check' },
    { id: 'who', name: 'Reviewer', type: 'person' },
    { id: 'url', name: 'Spec', type: 'link' },
  ];
  const { me } = await owner.state();
  ok(await owner.sync(op('projects', 'add', 'f1', { name: 'Fields', fields }), op('projects', 'add', 'f2', { name: 'Plain' })));
  const all = { txt: ' Acme ', num: 0, day: '2027-02-01', one: 'a', few: ['i', 'w', 'i'], chk: true, who: me, url: 'https://example.com/a' };
  ok(await owner.sync(op('tasks', 'add', 'f', { project: 'f1', title: 'F', recur: 'Daily', due: '2027-01-01', custom: { ...all, gone: 'x' } })));
  const stored = { ...all, txt: 'Acme', few: ['w', 'i'] };
  assert.deepEqual((await task('f')).custom, stored);

  const set = custom => owner.sync(op('tasks', 'set', 'f', { custom }));
  const wrong = { txt: 5, num: '5', day: '2027-02-31', one: 7, few: 'w', chk: 'yes', who: 5, url: 'javascript:alert(1)//https://x' };
  for (const [k, v] of Object.entries(wrong)) assert.equal((await set({ [k]: v })).status, 400, k);
  ok(await set({ num: 12.5, chk: false, day: null }));
  const now = { ...stored, num: 12.5 };
  delete now.chk;
  delete now.day;
  assert.deepEqual((await task('f')).custom, now, 'the others stay');
  assert.ok((await owner.state()).activity.some(x => x.task === 'f' && x.extra === '(Budget, Launch, Billable)'));
  ok(await set({ who: 'nobody', url: ' ' }));
  assert.deepEqual(Object.keys((await task('f')).custom).sort(), ['few', 'num', 'one', 'txt']);

  ok(await owner.sync(op('projects', 'set', 'f1', { fields: fields.slice(1) })));
  ok(await set({ num: 1 }));
  assert.equal((await task('f')).custom.txt, 'Acme', 'kept for undo');
  ok(await owner.sync(op('tasks', 'set', 'f', { project: 'f2' })));
  ok(await owner.sync(op('tasks', 'set', 'f', { project: 'f1' })));
  assert.equal((await task('f')).custom.num, 1);
  ok(await owner.sync(op('tasks', 'set', 'f', { status: 'done' })));
  assert.equal((await owner.state()).tasks.find(t => t.title === 'F' && t.id !== 'f').custom.num, 1, 'the next occurrence has them too');

  const no = async list => assert.equal((await owner.sync(op('projects', 'set', 'f1', { fields: list }))).status, 400);
  await no([{ id: 'num', name: 'Budget', type: 'text' }]);
  await no([{ id: 'x', name: 'X', type: 'select' }]);
  await no([{ id: 'x', name: 'X', type: 'nope' }]);
  await no([fields[0], { ...fields[1], name: 'client' }]);
});

test('fields: through the API', async () => {
  const fields = [
    { name: 'Stage', type: 'select', options: [{ name: 'Alpha' }, { name: 'Beta' }] },
    { name: 'Platforms', type: 'multi', options: [{ name: 'Web' }, { name: 'iOS' }] },
    { name: 'Reviewer', type: 'person' },
    { name: 'Billable', type: 'check' },
    { name: 'Points', type: 'number' },
  ];
  const p = (await h.v1(key, 'POST', '/projects', { name: 'Api Fields', fields })).body;
  const t = (await h.v1(key, 'POST', '/tasks', { project: p.key, title: 'T', fields: { stage: 'beta', Platforms: ['iOS'], Reviewer: 'me' } })).body;
  assert.deepEqual(t.fields, { Stage: 'Beta', Platforms: ['iOS'], Reviewer: { id: p.lead, name: 'Olive Owner' }, Billable: false, Points: null });
  const patch = f => h.v1(key, 'PATCH', '/tasks/' + t.key, { fields: f });
  assert.equal((await patch({ Nope: 1 })).status, 404);
  assert.equal((await patch({ Stage: 'Gamma' })).status, 404);
  assert.equal((await patch({ Points: 'many' })).status, 400);
  const after = (await patch({ Points: 3, Stage: null })).body.fields;
  assert.deepEqual([after.Points, after.Stage, after.Platforms], [3, null, ['iOS']]);

  // Rename an option by its id, and drop another field.
  const [stage, platforms] = p.fields;
  const ios = platforms.options[1];
  const next = [stage, { ...platforms, options: [{ name: 'Web' }, { ...ios, name: 'iPhone' }] }];
  const q = (await h.v1(key, 'PATCH', '/projects/' + p.key, { fields: next })).body;
  assert.equal(q.fields[1].options[0].id, platforms.options[0].id);
  assert.deepEqual((await h.v1(key, 'GET', '/tasks/' + t.key)).body.fields, { Stage: null, Platforms: ['iPhone'] });
  for (const bad of [[{ type: 'text' }], [{ name: 'X', type: 'multi', options: [null] }], [{ name: 'X', type: 'multi', options: 'a' }]])
    assert.equal((await h.v1(key, 'PATCH', '/projects/' + p.key, { fields: bad })).status, 400);
});
