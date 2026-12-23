import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

/* The views import `virtual:icons`, so they load through Vite. */
globalThis.document = { querySelectorAll: () => [], addEventListener() {} };
globalThis.addEventListener ??= () => {};
const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null },
  plugins: [
    { name: 'icons', resolveId: id => (id === 'virtual:icons' ? '\0icons' : null), load: id => (id === '\0icons' ? 'export const ICONS = {};' : null) },
  ],
});
after(() => vite.close());
const { barStart, dragDates, linkProblem, monthLabel, timelineHtml, timelineRange } = await vite.ssrLoadModule('/src/views/timeline.js');
const { S } = await vite.ssrLoadModule('/src/core/store.js');
const { TODAY, addD, diffD, dOff } = await vite.ssrLoadModule('/src/core/utils.js');

const task = (id, project, phase, more) => ({ id, title: id, project, phase, status: 'todo', assignee: null, start: dOff(0), due: dOff(2), deps: [], rels: [], subtasks: [], custom: {}, ...more }); // prettier-ignore
const project = (id, phases) => ({ id, name: id.toUpperCase(), color: 'indigo', columns: [], fields: [], phases });
/* Two projects whose phases share an id, as migrated ones do. */
const web = project('web', [{ id: 'ms0', name: 'Launch', end: dOff(20) }, { id: 'ms1', name: 'Beta', start: dOff(-2), end: dOff(5) }]); // prettier-ignore
const app = project('app', [{ id: 'ms0', name: 'Store', end: dOff(9) }]);
const tasks = [task('launch', 'web', 'ms0', { deps: ['beta'] }), task('loose', 'web', null), task('beta', 'web', 'ms1'), task('store', 'app', 'ms0')];
S.data = { projects: [web, app], projOrder: ['web', 'app'], tasks, members: [], former: [], labels: [], baselines: [] };
const groups = html => [...html.matchAll(/<div class="tl-row g">.*?<span class="trunc">(.*?)<\/span>/g)].map(m => m[1]);

test('a project with phases starts out nested under them, by date, with the rest last', () => {
  const html = timelineHtml(tasks.slice(0, 3), 'p:web', web);
  assert.deepEqual(groups(html), ['Beta', 'Launch', 'No phase']);
  // Rows: Beta, beta, Launch, launch, ... of 36px each; the line joins the middles of the two bars.
  const [x1, y1, x2, y2] = html.match(/data-from="beta" data-to="launch"[^>]* data-at="([^"]+)"/)[1].split(' ').map(Number); // prettier-ignore
  assert.deepEqual([y1, y2, x1 - x2], [1.5 * 36, 3.5 * 36, 3 * 32]);
  assert.match(html, new RegExp(`top:${3 * 36 + 7}px;width:96px" data-bar="launch"`));
});
test('a phase is a bar from its start to its end, also without tasks', () => {
  const html = timelineHtml([], 'p:web', web);
  assert.deepEqual(groups(html), ['Beta', 'Launch']);
  assert.match(html, new RegExp(`class="tl-phase"[^>]*width:${8 * 32}px" title="Beta`));
  assert.match(html, new RegExp(`class="tl-phase"[^>]*width:32px" title="Launch`), 'one day when it has no start');
});
test('across projects, phases with the same id stay apart', () => {
  S.ui.tlGroup = 'phase';
  assert.deepEqual(groups(timelineHtml(tasks, 'tl', null)), ['Beta · WEB', 'Store · APP', 'Launch · WEB', 'No phase']);
});
test('the timeline runs from a month before the first date to a month after the last', () => {
  const span = dates => {
    const { rs, nDays } = timelineRange(dates);
    assert.equal(nDays % 7, 0);
    return [rs, addD(rs, nDays - 1)].map(d => diffD(d, TODAY));
  };
  const near = (n, want, side) => assert.ok(side * (n - want) >= 0 && Math.abs(n - want) < 14, `${n} is not near ${want}`);
  const [a, b] = span([dOff(-200), null, dOff(300)]);
  near(a, -230, -1);
  near(b, 330, 1);
  const [c, d] = span([]);
  near(c, -21, -1);
  near(d, 70, 1);
  const [e, f] = span(['0001-01-01', '9999-12-31']);
  near(e, -1826, -1);
  near(f, 1826, 1);
});
test('month labels shrink with the room they have', () => {
  const d = new Date(2026, 10, 1);
  assert.deepEqual([330, 110, 64, 32].map(w => monthLabel(d, w)), ['November 2026', 'Nov 2026', 'Nov', '']); // prettier-ignore
});
test('dragging an edge changes one date and keeps at least a day', () => {
  const t = { start: '2026-02-26', due: '2026-03-02' };
  assert.deepEqual(dragDates(t, 'due', 3), { start: '2026-02-26', due: '2026-03-05' });
  assert.deepEqual(dragDates(t, 'start', -1), { start: '2026-02-25', due: '2026-03-02' });
  assert.deepEqual(dragDates(t, 'start', 99), { start: '2026-03-02', due: '2026-03-02' });
  assert.deepEqual(dragDates(t, 'due', -99), { start: '2026-02-26', due: '2026-02-26' });
  assert.deepEqual(dragDates(t, undefined, 1), { start: '2026-02-27', due: '2026-03-03' });
});
test('a task with only a due date stretches from either edge', () => {
  const t = { start: null, due: '2026-03-02' };
  assert.equal(barStart(t), '2026-03-02');
  assert.deepEqual(dragDates(t, 'due', 2), { start: '2026-03-02', due: '2026-03-04' });
  assert.deepEqual(dragDates(t, 'start', -2), { start: '2026-02-28', due: '2026-03-02' });
  assert.deepEqual(dragDates(t, undefined, 1), { start: null, due: '2026-03-03' });
});
test('a task can block another unless they are linked, looped or in different projects', () => {
  const [a, b, c, other] = [task('a', 'web'), task('b', 'web', null, { deps: ['a'] }), task('c', 'web', null, { deps: ['b'] }), task('other', 'app')];
  S.data.tasks = [a, b, c, other];
  assert.equal(linkProblem(a, c), '');
  assert.match(linkProblem(a, b), /already blocks/);
  assert.match(linkProblem(c, a), /block each other/, 'also through a task between them');
  assert.match(linkProblem(a, other), /own project/);
});
