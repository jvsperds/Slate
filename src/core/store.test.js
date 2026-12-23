import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { querySelectorAll: () => [] };
const { S, stepsOf, taskProg } = await import('./store.js');

test("a task's progress counts its checklist and its child tasks", () => {
  const t = (id, more) => ({ id, status: 'todo', subtasks: [], rels: [], ...more });
  const child = (id, more) => t(id, { rels: [{ type: 'part', task: 'dad' }], ...more });
  const dad = t('dad', { subtasks: [{ done: true }, { done: false }] });
  S.data = { tasks: [dad, child('a', { status: 'done' }), child('b'), t('friend', { rels: [{ type: 'relates', task: 'dad' }] })] };
  assert.deepEqual(stepsOf(dad), { done: 2, total: 4, pct: 50 });
  S.data.tasks.push(child('shipped', { status: 'done', archived: true }), child('dropped', { archived: true }));
  assert.deepEqual([stepsOf(dad).total, taskProg(dad)], [5, 60], 'an archived child counts only if it was finished');
  assert.equal(taskProg(S.data.tasks[2]), 5, 'without parts, the status decides');
});
