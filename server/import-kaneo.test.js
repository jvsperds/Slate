import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { openDb } from './db.js';
import { createDomain } from './domain.js';
import { importKaneo, labelColor } from './import-kaneo.js';
import { harness } from './harness.js';

const task = (id, number, status, o = {}) => ({
  id,
  number,
  status,
  title: `Task ${id}`,
  description: null,
  priority: 'no-priority',
  startDate: null,
  dueDate: null,
  recurrence: null,
  createdAt: '2026-01-02T03:04:05.000Z',
  userId: null,
  labels: [],
  ...o,
});
const column = (slug, name, isFinal, tasks) => ({ id: slug, slug, columnId: 'c-' + slug, name, isFinal, tasks });
const board = (columns, planned = [], archived = [], pagination = {}) => ({ data: { columns, plannedTasks: planned, archivedTasks: archived }, pagination });
const lab = (id, name, color, taskId = null) => ({ id, name, color, taskId });
const project = (id, slug, o = {}) => ({ id, slug, name: `Project ${slug}`, description: '', archivedAt: null, lastTaskNumber: 9, ...o });
const first = [
  column('to-do', 'To Do', false, [
    task('a', 3, 'to-do', {
      description: 'See https://example.com/x?a=1&b=2\n<b>raw</b>',
      dueDate: '2026-12-18T08:00:00.000Z',
      startDate: '2026-12-16T12:00:00.000Z',
      priority: 'high',
      userId: 'u1',
      labels: [lab('l1a', 'Printing', '#3B82F6')],
    }),
  ]),
  column('waiting', 'Waiting', false, [task('b', 4, 'waiting', { userId: 'u2', recurrence: { frequency: 'yearly', interval: 1 } })]),
];
const ROUTES = {
  '/api/workspace': [{ id: 'w1', name: 'Main' }, { id: 'w2', name: 'Side' }], // prettier-ignore
  '/api/workspace/w1/members': [{ id: 'u1', name: 'Olive', email: 'OLIVE@example.com' }, { id: 'u2', name: 'Pat', email: 'pat@example.com' }], // prettier-ignore
  '/api/workspace/w2/members': [],
  '/api/label/workspace/w1': [lab('l1a', 'Printing', '#3B82F6', 'a'), lab('l1', 'Printing', '#3B82F6'), lab('l2', 'bug', 'red')],
  '/api/label/workspace/w2': [],
  '/api/project?w1': [project('p1', 'WEB'), project('p2', 'OLD', { archivedAt: '2026-01-05T00:00:00.000Z' })],
  '/api/project?w2': [project('p3', 'WEB')],
  '/api/task/tasks/p1?1.1': board(first, [], [], { totalPages: 2, relatedTotalPages: 2 }),
  '/api/task/tasks/p1?1.2': board([column('to-do', 'To Do', false, [task('a', 3, 'to-do', { labels: [lab('l2a', 'bug', 'red')] })])], [], [], {
    totalPages: 2,
    relatedTotalPages: 2,
  }),
  '/api/task/tasks/p1?2.1': board(
    [column('shipped', 'Shipped', true, [task('c', 5, 'shipped')])],
    [task('d', 6, 'planned', { descriptionDeferred: true })],
    [task('e', 7, 'archived')],
    { totalPages: 2, relatedTotalPages: 1 },
  ),
  '/api/task/tasks/p2?1.1': board([]),
  '/api/task/tasks/p3?1.1': board([column('to-do', 'To Do', false, [task('f', 1, 'to-do')])]),
  '/api/task/d': { description: 'long text' },
  '/api/task-relation/project/p1': [
    { id: 'r1', sourceTaskId: 'a', targetTaskId: 'b', relationType: 'blocks' },
    { id: 'r2', sourceTaskId: 'c', targetTaskId: 'd', relationType: 'subtask' },
    { id: 'r3', sourceTaskId: 'c', targetTaskId: 'e', relationType: 'related' },
  ],
  '/api/comment/a': [
    { id: 'm1', userId: 'u1', content: 'mine', createdAt: '2026-01-03T00:00:00.000Z', user: { name: 'Olive' } },
    { id: 'm2', userId: 'u2', content: 'hello', createdAt: '2026-01-04T00:00:00.000Z', user: { name: 'Pat' } },
  ],
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-kaneo-'));
const methods = new Set();
let kaneo, db, domain, run, busy;
before(async () => {
  kaneo = http.createServer((req, res) => {
    methods.add(req.method);
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams;
    const k = u.pathname + (q.has('workspaceId') ? '?' + q.get('workspaceId') : q.has('page') ? `?${q.get('page')}.${q.get('relatedPage')}` : '');
    const status = req.headers.authorization !== 'Bearer secret' ? 401 : !busy++ ? 429 : k in ROUTES ? 200 : k.startsWith('/api/comment/') ? 200 : 404;
    res.writeHead(status, { 'Content-Type': 'application/json', 'Retry-After': '0.01' }).end(JSON.stringify(ROUTES[k] ?? []));
  });
  await new Promise(r => kaneo.listen(0, '127.0.0.1', r));
  db = openDb(dir);
  domain = createDomain(db);
  domain.setup({ name: 'Olive', email: 'olive@example.com', pw: 'x' });
  busy = 0;
  run = o => importKaneo({ db, url: `http://127.0.0.1:${kaneo.address().port}/dashboard/`, key: 'secret', tz: 'America/Los_Angeles', ...o });
});
after(() => {
  kaneo.close();
  kaneo.closeAllConnections();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
const state = () => domain.state(db.get("SELECT * FROM members WHERE role = 'Owner'"));

test('a dry run reports everything and saves nothing', async () => {
  const v = domain.version?.() ?? state().v;
  const r = await run({});
  assert.deepEqual(r.made, { projects: 3, tasks: 6, labels: 2, comments: 2 }, 'the existing Bug label is reused');
  assert.match([...r.notes.keys()].join('\n'), /Column “Waiting” has no match/);
  assert.equal(state().projects.length, 0);
  assert.equal(state().v, v);
  await assert.rejects(run({ key: 'wrong' }), /refused the API key/);
  await assert.rejects(run({ workspace: 'Nope' }), /Main, Side/);
  await assert.rejects(run({ map: { Waiting: 'paused' } }), /Unknown status/);
});

test('the import keeps keys, dates, people, labels, comments and links', async () => {
  const dry = await run({});
  const r = await run({ apply: true });
  assert.deepEqual([r.made, [...r.notes]], [dry.made, [...dry.notes]], 'the dry run told the truth');
  const s = state();
  const t = Object.fromEntries(s.tasks.map(x => [x.id.slice(2), x]));
  const names = x => x.labels.map(i => s.labels.find(l => l.id === i).name);
  assert.deepEqual(s.projects.map(p => [p.key, p.archived, p.access]), [['WEB', false, 'private'], ['OLD', true, 'private'], ['WEB2', false, 'private']]); // prettier-ignore
  assert.deepEqual([t.a.key, t.a.status, t.a.priority, t.a.start, t.a.due, t.a.assignee], ['WEB-3', 'todo', 'high', '2026-12-16', '2026-12-18', s.me]);
  assert.equal(new Date(t.a.created).toISOString(), '2026-01-02T03:04:05.000Z');
  assert.equal(t.a.desc, '<p>See <a href="https://example.com/x?a=1&#38;b=2">https://example.com/x?a=1&#38;b=2</a><br>&#60;b&#62;raw&#60;/b&#62;</p>');
  assert.deepEqual(names(t.a), ['Printing', 'Bug'], 'labels from every page');
  assert.deepEqual([t.b.status, names(t.b), t.b.assignee, t.b.deps], ['todo', ['Waiting'], null, ['k_a']]);
  assert.deepEqual([t.c.status, t.c.deps, t.d.status, t.d.desc, t.e.status, t.e.archived], ['done', ['k_d'], 'backlog', '<p>long text</p>', 'done', true]);
  assert.equal(t.f.key, 'WEB2-1');
  assert.deepEqual(s.comments.map(c => c.text), ['mine', 'Pat wrote in Kaneo:\nhello']); // prettier-ignore
  assert.deepEqual([s.activity.length, s.notifs.length], [0, 0], 'no flood of notifications');
  assert.deepEqual([...methods], ['GET'], 'Kaneo is only read');
});

test('a second run adds only what is new and leaves edits alone', async () => {
  const me = db.get("SELECT * FROM members WHERE role = 'Owner'");
  domain.apply(me, [
    { c: 'tasks', t: 'set', id: 'k_a', set: { title: 'Edited here', status: 'done' } },
    { c: 'tasks', t: 'add', id: 'mine', set: { project: 'k_p1', title: 'Made here' } },
    { c: 'tasks', t: 'del', id: 'k_c' },
  ]);
  assert.equal(db.row('tasks', 'mine').key, 'WEB-10', 'numbers go on after the last one Kaneo gave out');
  assert.deepEqual((await run({ apply: true })).made, { projects: 0, tasks: 0, labels: 0, comments: 0 });
  first[0].tasks.push(task('g', 10, 'to-do'));
  const r = await run({ apply: true });
  first[0].tasks.pop();
  assert.deepEqual(r.made, { projects: 0, tasks: 1, labels: 0, comments: 0 });
  const s = state();
  assert.equal(s.tasks.find(t => t.id === 'k_a').title, 'Edited here');
  assert.ok(!s.tasks.some(t => t.id === 'k_c'));
  assert.equal(s.tasks.find(t => t.id === 'k_g').key, 'WEB-11', 'a number taken here is not used twice');
});

test('columns can be mapped by name, and colours find their nearest match', async () => {
  const r = await run({ map: { waiting: 'review' } });
  assert.ok(![...r.notes.keys()].some(n => n.includes('Waiting')));
  assert.deepEqual(['#EF4444', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#64748B', 'pink', 'x'].map(labelColor), ['red', 'amber', 'green', 'blue', 'violet', 'rose', 'gray', 'rose', 'gray']); // prettier-ignore
});

test('the owner can import from a running app; nobody else can', async () => {
  const h = harness();
  await h.start();
  try {
    await h.setup();
    const go = (who, o) => who.call('POST', '/api/import/kaneo', { url: `http://127.0.0.1:${kaneo.address().port}`, key: 'secret', ...o });
    assert.equal((await go(await h.join('Admin', 'ada@example.com', 'Ada'))).status, 403);
    assert.equal((await go(h.owner, { key: 'wrong' })).status, 400);
    assert.equal((await go(h.owner, { url: 'not a url' })).status, 400);
    const dry = (await go(h.owner)).body;
    assert.deepEqual([dry.made.tasks, dry.unmatched], [6, ['Waiting']]);
    assert.equal((await h.owner.state()).tasks.length, 0);
    assert.equal((await go(h.owner, { apply: true, map: { Waiting: 'review' } })).status, 200);
    const s = await h.owner.state();
    assert.deepEqual([s.tasks.length, s.tasks.find(t => t.id === 'k_b').status], [6, 'review']);
  } finally {
    await h.end();
  }
});
