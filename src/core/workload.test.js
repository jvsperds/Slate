import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEstimate } from './constants.js';
import { workload } from './workload.js';

test('estimates are read as working time', () => {
  assert.deepEqual(['30m', '2h', '1.5d', '1w 2d', '1d 4h', ' 2 D '].map(parseEstimate), [30, 120, 720, 3360, 720, 960]);
  assert.deepEqual(['', null, 'soon', '3', '4h 1d', '0h', '-1d'].map(parseEstimate), Array(7).fill(null));
});

test('work is spread over the working days that are left', () => {
  const t = (id, more) => ({ id, assignee: 'a', status: 'todo', start: null, due: null, estimate: null, ...more });
  const tasks = [
    t('two weeks', { start: '2026-12-10', due: '2026-12-25', estimate: '7d' }), // Wed 16 to Thu 24: seven working days left
    t('late', { due: '2026-12-01', estimate: '8h' }), // 3h tracked
    t('unread', { due: '2026-12-20', estimate: 'a lot' }),
    t('undated', { estimate: '1d' }),
    t('done', { due: '2026-12-16', estimate: '1d', status: 'done' }),
    t('nobody', { due: '2026-12-16', estimate: '1d', assignee: null }),
  ];
  const at = (today, off = ['2026-12-25']) =>
    workload(tasks, { today, weeks: ['2026-12-14', '2026-12-21'], off: new Set(off), tracked: id => (id === 'late' ? 180 : 0) });
  const { fits, people } = at('2026-12-16');
  assert.deepEqual(fits, [3 * 480, 4 * 480]);
  assert.deepEqual([...people.keys()], ['a']);
  assert.deepEqual(people.get('a').mins.map(Math.round), [3 * 480 + 300, 4 * 480]);
  assert.equal(people.get('a').unplanned, 2);
});
