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
const { barStart, dragDates, headerUnits, linkProblem, monthLabel, slackOf, timelineHtml, timelineRange, tlOf } =
  await vite.ssrLoadModule('/src/views/timeline.js');
const { S } = await vite.ssrLoadModule('/src/core/store.js');
const { TODAY, addD, diffD, dOff } = await vite.ssrLoadModule('/src/core/utils.js');

const task = (id, project, phase, more) => ({ id, title: id, project, phase, status: 'todo', assignee: null, start: dOff(0), due: dOff(2), deps: [], rels: [], subtasks: [], custom: {}, ...more }); // prettier-ignore
const project = (id, phases) => ({ id, name: id.toUpperCase(), color: 'indigo', columns: [], fields: [], phases });
/* Two projects whose phases share an id, as migrated ones do. */
const web = project('web', [{ id: 'ms0', name: 'Launch', end: dOff(20) }, { id: 'ms1', name: 'Beta', start: dOff(-2), end: dOff(5) }]); // prettier-ignore
const app = project('app', [{ id: 'ms0', name: 'Store', end: dOff(9) }]);
const tasks = [task('launch', 'web', 'ms0', { deps: ['beta'] }), task('loose', 'web', null), task('beta', 'web', 'ms1'), task('store', 'app', 'ms0')];
S.data = { ws: { holidays: [] }, projects: [web, app], projOrder: ['web', 'app'], tasks, members: [], former: [], labels: [], baselines: [] };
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
  tlOf('tl').group = 'phase';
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
test('the whole plan fits the width it has, from its first to its last date', () => {
  S.ui.tlBox = { w: 700, h: 200 };
  tlOf('p:web').zoom = 'fit';
  const { rs, nDays } = timelineRange([dOff(100), dOff(400)], 'fit');
  const from = diffD(rs, TODAY);
  assert.ok(from < 100 && from > 85 && from + nDays > 401 && from + nDays < 415, 'without today, which is not part of it');
  const html = timelineHtml(tasks.slice(0, 3), 'p:web', web);
  assert.match(html, /class="tl-grid" style="width:700(\.0+\d*)?px;height:144px"/);
  assert.match(html, /--rh:24px/, 'six rows share the 148px under the header, but none gets below 22px');
  tlOf('p:web').zoom = 'week';
  S.ui.tlBox = null;
});
test('the header gets coarser as days get narrower', () => {
  assert.deepEqual([32, 11, 4, 0.3].map(headerUnits), [['month', 'day'], ['month', 'week'], ['year', 'month'], ['year', 'quarter']]); // prettier-ignore
});
test('a collapsed group keeps its row and bar and hides its tasks and their lines', () => {
  const gk = timelineHtml(tasks, 'p:web', web).match(/data-gk="([^"]+)" aria-expanded="true" aria-label="Beta"/)[1];
  tlOf('p:web').shut[gk] = true;
  const html = timelineHtml(tasks.slice(0, 3), 'p:web', web);
  assert.deepEqual(groups(html), ['Beta', 'Launch', 'No phase']);
  assert.doesNotMatch(html, /data-bar="beta"|data-from="beta"/);
  assert.match(html, /class="tl-phase"[^>]*title="Beta/);
  assert.match(html, /data-bar="launch"/);
  tlOf('p:web').shut = {};
});
test('tasks without a due date show only when asked for', () => {
  const ts = [tasks[0], task('someday', 'web', null, { due: null })];
  assert.doesNotMatch(timelineHtml(ts, 'p:web', web), /someday/);
  S.ui.tlUndated = true;
  assert.match(timelineHtml(ts, 'p:web', web), /data-a="tlSchedule" data-id="someday"/);
  S.ui.tlUndated = false;
});
test('a picked sort decides the order in a group; otherwise the start does', () => {
  tlOf('p:web').group = 'none';
  const ts = [task('b', 'web', null), task('a', 'web', null, { start: dOff(1) })];
  const order = () => [...timelineHtml(ts, 'p:web', web).matchAll(/data-bar="(\w+)"/g)].map(m => m[1]).join('');
  assert.equal(order(), 'ba');
  S.views['p:web'].sort = { f: 'title', dir: 1 };
  ts.reverse();
  assert.equal(order(), 'ab');
  S.views['p:web'].sort = { f: 'manual', dir: 1 };
  tlOf('p:web').group = null;
});
test('overdue tasks and blockers that end too late are marked, unless done', () => {
  const [a, b] = [task('a', 'web', null, { start: dOff(-5), due: dOff(-2) }), task('b', 'web', null, { start: dOff(-2), deps: ['a'] })];
  S.data.tasks = [a, b];
  const html = timelineHtml([a, b], 'p:web', web);
  assert.match(html, /class="bar late"[^>]*data-bar="a"[^>]*2 days overdue/);
  assert.match(html, /data-bar="b"[^>]*starts before its blocker “a” ends/);
  assert.match(html, /<g class="late" data-from="a"/);
  a.status = 'done';
  assert.doesNotMatch(timelineHtml([a, b], 'p:web', web), /overdue|starts before|class="late"/);
  S.data.tasks = tasks;
});
test('slack counts working days to the finish, through the tasks that follow', () => {
  // 2026-12-04 is a Friday.
  const at = (id, start, due, deps = [], more) => task(id, 'web', null, { start, due, deps, ...more });
  const slack = slackOf([
    at('a', '2026-12-01', '2026-12-04'),
    at('b', '2026-12-07', '2026-12-09', ['a']),
    at('side', '2026-12-01', '2026-12-02', ['gone']),
    at('early', '2026-12-01', '2026-12-03', []),
    at('c', '2026-12-08', '2026-12-08', ['early']),
    at('weekend', '2026-12-05', '2026-12-06'),
    at('old', '2026-12-01', '2027-01-01', [], { status: 'done' }),
  ]);
  assert.deepEqual(Object.fromEntries(slack), { a: 0, b: 0, side: 5, early: 3, c: 1, weekend: 3 });
  const loop = slackOf([at('x', '2026-12-01', '2026-12-02', ['y']), at('y', '2026-12-03', '2026-12-04', ['x'])]);
  assert.equal(loop.size, 2);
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
test('lag and holidays take slack away', () => {
  const t = (id, start, due, more) => task(id, 'web', null, { start, due, ...more });
  const ts = [t('a', '2026-12-21', '2026-12-21'), t('b', '2026-12-28', '2026-12-28', { deps: ['a'], lags: { a: 2 } })];
  assert.equal(slackOf(ts).get('a'), 2);
  assert.equal(slackOf(ts, new Set(['2026-12-24', '2026-12-25'])).get('a'), 0);
});
test('a task that does not wait out its lag is marked', () => {
  const [a, b] = [task('a', 'web', null, { due: dOff(0) }), task('b', 'web', null, { start: dOff(7), due: dOff(9), deps: ['a'], lags: { a: 4 } })];
  S.data.tasks = [a, b];
  assert.doesNotMatch(timelineHtml([a, b], 'p:web', web), /too soon/);
  b.lags.a = 6;
  assert.match(timelineHtml([a, b], 'p:web', web), /data-bar="b"[^>]*starts too soon after its blocker “a”/);
  S.data.tasks = tasks;
});
test('on paper a long plan shrinks to one page', () => {
  S.ui.printing = true;
  const many = Array.from({ length: 60 }, (_, i) => task('t' + i, 'web', null));
  const html = timelineHtml(many, 'p:web', web);
  const [, rh] = html.match(/--rh:(\d+)px/);
  const [, k] = html.match(/--k:([\d.]+)/);
  assert.ok((52 + 63 * rh) / k <= 660 && k > 1 && k < 3);
  assert.match(timelineHtml(many.slice(0, 2), 'p:web', web), /--k:1"/);
  S.ui.printing = false;
});
