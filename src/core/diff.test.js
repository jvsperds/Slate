import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLLECTIONS, clone, diff, patch } from './diff.js';

const doc = tasks => ({ ...Object.fromEntries(COLLECTIONS.map(c => [c, []])), ws: { name: 'W' }, user: { prefs: {} }, tasks });

test('patch(a, diff(a, b)) gives b', () => {
  const a = doc([
    { id: '1', title: 'a', labels: [] },
    { id: '2', title: 'b' },
  ]);
  const b = {
    ...doc([
      { id: '1', title: 'a', labels: ['x'] },
      { id: '3', title: 'c' },
    ]),
    ws: { name: 'New' },
  };
  patch(a, diff(a, b));
  assert.deepEqual(a, b);
  assert.deepEqual(diff(a, b), []);
});
test('a remote change merges with an unsaved local edit and keeps object identity', () => {
  const base = doc([{ id: '1', title: 'old', status: 'todo' }]);
  const local = clone(base);
  const held = local.tasks[0];
  held.title = 'typed here';
  const remote = clone(base);
  Object.assign(remote.tasks[0], { title: 'typed there', status: 'done' });
  patch(local, diff(base, remote), base);
  assert.deepEqual(held, { id: '1', title: 'typed here', status: 'done' });
  assert.equal(diff(remote, local)[0].set.title, 'typed here', 'and the local edit is still waiting to be sent');
});
test('undo reverses only its own change', () => {
  const before = doc([{ id: '1', title: 'a' }]);
  const after = doc([]);
  const now = doc([{ id: '2', title: 'arrived meanwhile' }]);
  patch(now, diff(after, before));
  assert.deepEqual(
    now.tasks.map(t => t.id),
    ['2', '1'],
  );
});
test('custom fields merge one by one', () => {
  const base = doc([{ id: '1', custom: { a: 1, b: 1, c: 1 } }]);
  const local = clone(base);
  local.tasks[0].custom = { a: 2, b: 1 };
  assert.deepEqual(diff(base, local)[0].set, { custom: { c: null, a: 2 } });
  const remote = clone(base);
  remote.tasks[0].custom = { a: 9, c: 1, d: 4 };
  patch(local, diff(base, remote), base);
  assert.deepEqual(local.tasks[0].custom, { a: 2, d: 4 }, 'my edits stay, theirs arrive');
  assert.deepEqual(diff(doc([{ id: '1', custom: { a: 1, b: 2 } }]), doc([{ id: '1', custom: { b: 2, a: 1 } }])), [], 'order does not matter');
});
