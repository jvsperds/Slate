import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.js';
import { harness, op } from './harness.js';
import { schedule } from './schedule.js';
import { addWorkdays, workdayNo } from '../src/core/workdays.js';

const h = harness();
let owner, bea;
const task = async id => (await owner.state()).tasks.find(t => t.id === id);
const dates = async id => {
  const { start, due, auto } = await task(id);
  return [start, due, auto];
};
const put = (name, body, q = '', who = owner) => who.call('POST', `/api/files?project=p1&type=doc&name=${name}${q}`, Buffer.from(body));
const fileIn = r => r.body.rows.find(x => x.c === 'files').row;
const onDisk = () => fs.readdirSync(path.join(h.dataDir, 'files'));

before(async () => {
  await h.start();
  owner = await h.setup();
  bea = await h.join('Member', 'bea@example.com', 'Bea');
  // 2026-12-07 is a Monday.
  const r = await owner.sync(
    op('projects', 'add', 'p1', { name: 'Web Site' }),
    op('tasks', 'add', 'a', { project: 'p1', title: 'A', start: '2026-12-07', due: '2026-12-08' }),
    op('tasks', 'add', 'b', { project: 'p1', title: 'B', start: '2026-12-07', due: '2026-12-09', deps: ['a'] }),
    op('tasks', 'add', 'c', { project: 'p1', title: 'C', deps: ['b'] }),
  );
  assert.equal(r.status, 200, r.text);
});
after(() => h.end());

test('schedule: skips weekends, keeps lengths, leaves done tasks and survives a loop', () => {
  const t = (id, deps, start, due, more) => ({ id, deps, start, due, auto: true, status: 'todo', ...more });
  assert.deepEqual(schedule([t('b', ['a'], '2026-12-01', '2026-12-03'), t('a', [], '2026-12-10', '2026-12-11')]), [
    { id: 'b', start: '2026-12-14', due: '2026-12-16' },
  ]);
  const fri = t('a', [], null, '2026-12-11');
  assert.deepEqual(schedule([fri, t('b', ['a'], '2026-12-03', '2026-12-16')]), [{ id: 'b', start: '2026-12-14', due: '2026-12-25' }], 'ten working days');
  assert.deepEqual(schedule([fri, t('b', ['a'], '2026-12-12', '2026-12-13')]), [{ id: 'b', start: '2026-12-14', due: '2026-12-14' }], 'a weekend is one day');
  assert.deepEqual(schedule([fri, t('b', ['a'], '2026-12-01', '2026-12-01', { status: 'done' })]), []);
  schedule([t('x', ['y'], null, '2026-12-01'), t('y', ['x'], null, '2026-12-01')]);
});

test('automatic tasks follow their blockers, and a start set by hand wins', async () => {
  const r = await owner.sync(op('tasks', 'set', 'b', { auto: true }), op('tasks', 'set', 'c', { auto: true }));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(await dates('b'), ['2026-12-09', '2026-12-11', true]);
  assert.deepEqual(await dates('c'), ['2026-12-14', '2026-12-14', true]);
  assert.ok(r.body.rows.some(x => x.id === 'c' && x.row.due === '2026-12-14'), 'the reply carries the moved tasks'); // prettier-ignore

  await owner.sync(op('tasks', 'set', 'a', { due: '2026-12-10' }));
  assert.deepEqual([await dates('b'), await dates('c')], [['2026-12-11', '2026-12-15', true], ['2026-12-16', '2026-12-16', true]]); // prettier-ignore
  await owner.sync(op('tasks', 'set', 'a', { due: '2026-12-08' }));
  assert.deepEqual(await dates('b'), ['2026-12-09', '2026-12-11', true], 'and back again');

  await owner.sync(op('tasks', 'set', 'b', { start: '2026-12-10' }));
  assert.deepEqual(await dates('b'), ['2026-12-10', '2026-12-11', false]);
  await owner.sync(op('tasks', 'set', 'a', { due: '2026-12-15' }));
  assert.deepEqual(await dates('b'), ['2026-12-10', '2026-12-11', false]);
});

test('moving a blocker to another project reschedules what it leaves behind', async () => {
  await owner.sync(
    op('projects', 'add', 'q1', { name: 'From' }),
    op('projects', 'add', 'q2', { name: 'To' }),
    op('tasks', 'add', 'q-late', { project: 'q1', title: 'Late', due: '2026-12-16' }),
    op('tasks', 'add', 'q-early', { project: 'q1', title: 'Early', due: '2026-12-08' }),
    op('tasks', 'add', 'q-next', { project: 'q1', title: 'Next', deps: ['q-late', 'q-early'], auto: true }),
  );
  assert.equal((await task('q-next')).start, '2026-12-17');
  await owner.sync(op('tasks', 'set', 'q-late', { project: 'q2' }));
  assert.equal((await task('q-next')).start, '2026-12-09');
});

test('blockers that would form a loop are refused', async () => {
  const r = await owner.sync(op('tasks', 'set', 'a', { deps: ['c'] }));
  assert.equal(r.status, 400);
  assert.deepEqual((await task('a')).deps, []);
});

test('Undo of a delete cannot close a loop, even across projects', async () => {
  await owner.sync(
    op('projects', 'add', 'r1', { name: 'One' }),
    op('projects', 'add', 'r2', { name: 'Two' }),
    op('tasks', 'add', 'rb', { project: 'r2', title: 'B' }),
    op('tasks', 'add', 'ra', { project: 'r1', title: 'A', deps: ['rb'] }),
    op('tasks', 'add', 'rc', { project: 'r2', title: 'C', deps: ['ra'] }),
  );
  await owner.sync(op('tasks', 'del', 'ra'));
  assert.deepEqual((await task('rc')).deps, []);
  assert.equal((await owner.sync(op('tasks', 'set', 'rb', { deps: ['rc'] }))).status, 200);
  const undo = await owner.sync(op('tasks', 'add', 'ra', { project: 'r1', title: 'A', deps: ['rb'] }), op('tasks', 'set', 'rc', { deps: ['ra'] }));
  assert.equal(undo.status, 400);
});

test('a baseline keeps the plan as the server saw it', async () => {
  const was = await dates('a');
  assert.equal((await bea.sync(op('baselines', 'add', 'x1', { project: 'p1', name: 'No' }))).status, 403);
  const r = await owner.sync(op('baselines', 'add', 'x1', { project: 'p1', name: 'Kick-off', items: [{ id: 'made-up' }] }));
  assert.equal(r.status, 200, r.text);
  await owner.sync(op('tasks', 'set', 'a', { start: '2026-12-01', due: '2026-12-02' }));
  const [b] = (await owner.state()).baselines;
  assert.deepEqual(b.items.map(i => i.id), ['a', 'b', 'c']); // prettier-ignore
  assert.deepEqual([b.items[0].start, b.items[0].due], was.slice(0, 2));
  await owner.sync(op('projects', 'set', 'p1', { access: 'private' }));
  assert.deepEqual((await bea.state()).baselines, []);
  await owner.sync(op('baselines', 'del', 'x1'));
  await owner.sync(op('baselines', 'add', 'x1', { project: 'p1', name: 'Kick-off' }));
  assert.equal((await owner.state()).baselines[0].items.length, 3, 'Undo brings the saved plan back');
});

test('uploads are files on disk, in folders', async () => {
  const r = await put('plan.docx', 'hello', '&folder=' + encodeURIComponent('Contracts/2026'));
  assert.equal(r.status, 200, r.text);
  const f = fileIn(r);
  assert.deepEqual([f.folder, f.bytes, f.size], ['Contracts/2026', 5, '5 B']);
  assert.deepEqual([onDisk(), fs.readFileSync(path.join(h.dataDir, 'files', f.blob), 'utf8')], [[f.blob], 'hello']);
  assert.equal((await owner.call('GET', '/api/files/' + f.id)).text, 'hello');
  assert.equal((await owner.call('GET', '/api/files/' + fileIn(await put('empty.txt', '')).id)).text, '');
  for (const bad of ['../x', 'a//b', '/a', 'a/ b', 'a/..']) assert.equal((await put('x.doc', 'x', '&folder=' + encodeURIComponent(bad))).status, 400, bad);
  assert.equal((await put('x.doc', 'x', '', bea)).status, 404, 'a private project');
});

test('an upload is refused when access ends while it is on its way', async () => {
  const ann = await h.join('Admin', 'ann@example.com', 'Ann');
  const { me } = await ann.state();
  const before = onDisk().length;
  let more;
  const sent = fetch(h.base + '/api/files?project=q1&type=doc&name=slow.doc', {
    method: 'POST',
    headers: { Cookie: ann.cookie },
    body: new ReadableStream({ start: c => (c.enqueue(Buffer.from('a')), (more = c)) }),
    duplex: 'half',
  });
  for (let i = 0; i < 200 && !onDisk().some(f => f.endsWith('.part')); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal((await owner.call('DELETE', '/api/members/' + me)).status, 200);
  more.close();
  assert.deepEqual([(await sent).status, onDisk().length], [401, before]);
});

test('storage limits: only admins set them, and nothing is left behind when one is hit', async () => {
  const set = limits => owner.sync(op('ws', 'set', 'me', { limits }));
  assert.equal((await bea.sync(op('ws', 'set', 'me', { limits: { total: 0, project: 0, file: 0 } }))).status, 403);
  assert.equal((await set({ total: -1, project: 0, file: 0 })).status, 400);
  assert.equal((await set({ total: 3, project: 2, file: 1 })).status, 200);
  const before = onDisk().length;
  const mb = n => Buffer.alloc(n * 1024 * 1024);
  assert.match((await put('big.doc', mb(1.1))).text, /limit is 1 MB per file/);
  // Without a length the server only finds out while reading.
  const chunked = await fetch(h.base + '/api/files?project=p1&type=doc&name=big.doc', {
    method: 'POST',
    headers: { Cookie: owner.cookie },
    body: new ReadableStream({ start: c => (c.enqueue(mb(1.1)), c.close()) }),
    duplex: 'half',
  });
  assert.equal(chunked.status, 413);
  const one = await put('1.doc', mb(0.9));
  assert.equal(one.body.used, (await owner.state()).ws.used);
  assert.equal((await put('2.doc', mb(0.9))).status, 200);
  assert.match((await put('3.doc', mb(0.9))).text, /project is out of storage/);
  await owner.sync(op('projects', 'add', 'p2', { name: 'Other' }));
  const other = n => owner.call('POST', `/api/files?project=p2&type=doc&name=${n}.doc`, mb(0.9));
  assert.equal((await other(4)).status, 200);
  assert.match((await other(5)).text, /workspace is out of storage/);
  assert.equal(onDisk().length, before + 3, 'refused uploads leave no bytes');

  const { id: _i, ...copy } = fileIn(one);
  await owner.sync(op('files', 'add', 'f-copy', { ...copy, name: 'copy.doc' }));

  const usedNow = (await owner.state()).ws.used;
  await owner.sync(op('files', 'del', 'f-copy'));
  assert.equal((await owner.state()).ws.used, usedNow, 'copies share their bytes');
  await set({ total: 0, project: 0, file: 0 });
  assert.equal((await put('6.doc', mb(1.1))).status, 200, '0 is no limit');
});

test('deleted files stay on disk as long as a backup may name them', async () => {
  const f = fileIn(await put('old.doc', 'old'));
  const file = path.join(h.dataDir, 'files', f.blob);
  const later = Date.now() + 2 * 864e5;
  await owner.sync(op('files', 'del', f.id));
  h.app.db.purge(later);
  fs.utimesSync(file, 1, 1);
  h.app.db.purge(later);
  assert.ok(fs.existsSync(file), 'its row is gone, the bytes are kept');
  h.app.db.run('UPDATE blobs SET gone = 1000 WHERE id = ?', f.blob);
  const dir = path.join(h.dataDir, 'backups');
  const old = path.join(dir, 'slate-1970-01-01.db');
  fs.writeFileSync(old, '');
  fs.utimesSync(old, 0, 0);
  h.app.db.purge(later);
  assert.ok(fs.existsSync(file), 'an old backup that was not rotated out still counts');
  fs.rmSync(old);
  const stray = path.join(h.dataDir, 'files', 'stray.part');
  fs.writeFileSync(stray, 'x');
  h.app.db.purge(later);
  assert.deepEqual([fs.existsSync(file), fs.existsSync(stray)], [false, true], 'a recent stray may be an upload in progress');
});

test('files stored in the database by older versions still open', async () => {
  const f = fileIn(await put('legacy.doc', 'legacy'));
  await h.stop();
  fs.rmSync(path.join(h.dataDir, 'files', f.blob));
  const file = path.join(h.dataDir, 'slate.db');
  const sql = new DatabaseSync(file);
  sql.prepare('UPDATE blobs SET data = ? WHERE id = ?').run(Buffer.from('legacy'), f.blob);
  // Back to the schema before this release, then through its migration.
  sql.exec(`DROP TABLE deliveries; ALTER TABLE ws DROP COLUMN holidays; ALTER TABLE tasks DROP COLUMN lags; ALTER TABLE tasks DROP COLUMN auto; DROP TABLE baselines; ALTER TABLE files DROP COLUMN folder; ALTER TABLE files DROP COLUMN bytes;
    ALTER TABLE blobs DROP COLUMN gone; ALTER TABLE ws DROP COLUMN limits;
    ALTER TABLE projects DROP COLUMN columns; ALTER TABLE tasks DROP COLUMN col; ALTER TABLE projects DROP COLUMN fields; ALTER TABLE tasks DROP COLUMN custom;
    ALTER TABLE tasks DROP COLUMN rels; ALTER TABLE tasks DROP COLUMN phase; ALTER TABLE projects RENAME COLUMN phases TO milestones; DROP TABLE pages; PRAGMA user_version = 7`);
  sql.close();
  openDb(h.dataDir).close();
  await h.start();
  assert.equal((await owner.call('GET', '/api/files/' + f.id)).text, 'legacy');
  assert.equal((await owner.state()).files.find(x => x.id === f.id).bytes, 6);
});

test('schedule: holidays and lag push a task on, and its length stays in working days', () => {
  const t = (id, deps, start, due, more) => ({ id, deps, start, due, auto: true, status: 'todo', ...more });
  const a = t('a', [], null, '2026-12-23'); // a Wednesday
  const off = new Set(['2026-12-24', '2026-12-25', '2026-12-26']); // the last one is a Saturday
  assert.deepEqual(schedule([a, t('b', ['a'], '2026-12-03', '2026-12-04')], off), [{ id: 'b', start: '2026-12-28', due: '2026-12-29' }]);
  assert.deepEqual(schedule([a, t('b', ['a'], null, '2026-12-04', { lags: { a: 2, gone: 9 } })], off), [{ id: 'b', start: '2026-12-30', due: '2026-12-30' }]);
  const c = t('c', [], null, '2026-12-28');
  assert.equal(schedule([a, c, t('b', ['a', 'c'], null, '2026-12-01', { lags: { a: 5 } })])[0].start, '2026-12-31', 'the blocker that frees it last counts');
});

test('working days are numbered without gaps', () => {
  const off = new Set(['2026-12-25']);
  assert.equal(workdayNo('2026-12-28', off) - workdayNo('2026-12-24', off), 1);
  assert.equal(workdayNo('2026-12-26', off), workdayNo('2026-12-24', off));
  assert.equal(workdayNo('2026-12-25', off, true), workdayNo('2026-12-28', off, true));
  assert.equal(addWorkdays('2026-12-24', 1, off), '2026-12-28');
});

test('admins set holidays, which move automatic tasks at once; lag goes with its blocker', async () => {
  const made = await owner.sync(
    op('projects', 'add', 'h1', { name: 'Holidays' }),
    op('tasks', 'add', 'h-a', { project: 'h1', title: 'A', due: '2027-03-01' }),
    op('tasks', 'add', 'h-b', { project: 'h1', title: 'B', due: '2027-03-01', deps: ['h-a'], auto: true }),
  );
  assert.equal(made.status, 200, made.text);
  assert.deepEqual(await dates('h-b'), ['2027-03-02', '2027-03-02', true]);
  const holidays = [{ date: '2027-03-02', name: 'Founders day' }];
  assert.equal((await bea.sync(op('ws', 'set', 'me', { holidays }))).status, 403);
  assert.equal((await owner.sync(op('ws', 'set', 'me', { holidays: [{ date: 'soon', name: '' }] }))).status, 400);
  const r = await owner.sync(op('ws', 'set', 'me', { holidays }));
  assert.equal(r.status, 200, r.text);
  assert.ok(
    r.body.rows.some(x => x.id === 'h-b'),
    'the reply carries the moved task',
  );
  assert.deepEqual(await dates('h-b'), ['2027-03-03', '2027-03-03', true]);
  assert.deepEqual((await owner.state()).ws.holidays, holidays);

  assert.equal((await owner.sync(op('tasks', 'set', 'h-b', { lags: { 'h-a': -1 } }))).status, 400);
  await owner.sync(op('tasks', 'set', 'h-b', { lags: { 'h-a': 2, other: 3 } }));
  assert.deepEqual([(await task('h-b')).lags, (await task('h-b')).due], [{ 'h-a': 2 }, '2027-03-05']);
  const { key } = (await owner.call('POST', '/api/keys', { name: 'lag' })).body;
  const shown = (await h.v1(key, 'GET', `/tasks/${(await task('h-b')).key}`)).body;
  const a = (await task('h-a')).key;
  assert.deepEqual(shown.lags, { [a]: 2 });
  assert.deepEqual((await h.v1(key, 'PATCH', `/tasks/${shown.key}`, { lags: { [a]: 1 } })).body.lags, { [a]: 1 });
  assert.equal((await task('h-b')).due, '2027-03-04');
  await owner.sync(op('tasks', 'set', 'h-b', { deps: [] }));
  assert.deepEqual((await task('h-b')).lags, {});
  await owner.sync(op('ws', 'set', 'me', { holidays: [] }));
});

test('answers and the app are compressed for browsers that take it', async () => {
  const get = (url, enc) =>
    new Promise((ok, no) => http.get(h.base + url, { headers: { Cookie: owner.cookie, 'Accept-Encoding': enc } }, r => {
      const parts = [];
      r.on('data', d => parts.push(d)).on('end', () => ok({ enc: r.headers['content-encoding'], vary: r.headers.vary, body: Buffer.concat(parts) }));
    }).on('error', no)); // prettier-ignore
  const plain = await get('/api/state', 'identity');
  const small = await get('/api/state', 'br, gzip');
  assert.deepEqual([plain.enc, small.enc, small.vary], [undefined, 'gzip', 'Accept-Encoding']);
  assert.ok(small.body.length < plain.body.length / 2);
  assert.equal(JSON.parse(zlib.gunzipSync(small.body)).me, JSON.parse(plain.body).me);
  assert.equal((await get('/api/state', 'gzip;q=0')).enc, undefined);
});
