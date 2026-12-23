/* Two-factor sign-in, key limits, the sign-in log and backups. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { totp } from './auth.js';
import { openDb } from './db.js';
import { PW, cookieFrom, harness } from './harness.js';

const h = harness();
const { req, v1, client, join } = h;
let owner, bea;

before(async () => {
  await h.start();
  owner = await h.setup();
  bea = await join('Member', 'bea@example.com', 'Bea Member');
});
after(() => h.end());

// Independent of each other; password hashing is slow on purpose, so they overlap.
describe('accounts', { concurrency: true }, () => {
  test('API keys can be read only and can expire', async () => {
    const make = body => bea.call('POST', '/api/keys', { name: 'k', ...body });
    assert.equal((await make({ days: 0 })).status, 400);
    assert.equal((await make({ readonly: 'yes' })).status, 400);
    const { key } = (await make({ readonly: true, days: 30 })).body;
    assert.equal((await v1(key, 'GET', '/tasks')).status, 200);
    assert.equal((await v1(key, 'POST', '/labels', { name: 'Nope' })).status, 403);
    const rpc = (method, params) => req('POST', '/mcp', { jsonrpc: '2.0', id: 1, method, params }, { Authorization: `Bearer ${key}` });
    const { tools } = (await rpc('tools/list')).body.result;
    assert.ok(tools.length > 5 && tools.every(x => x.annotations.readOnlyHint));
    assert.equal((await rpc('tools/call', { name: 'create_label', arguments: { name: 'Nope' } })).body.result.isError, true);
    const row = (await bea.call('GET', '/api/account')).body.keys.find(k => k.readonly);
    assert.ok(row.expires > Date.now() + 29 * 864e5);
    h.app.db.update('api_keys', row.id, { expires: Date.now() - 1 });
    assert.equal((await v1(key, 'GET', '/tasks')).status, 401);
  });

  test('two-factor sign-in: codes work once, recovery codes, links and admin help', async () => {
    // Test vector from RFC 6238, appendix B.
    assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082');
    const dee = await join('Member', 'dee@example.com', 'Dee');
    const old = client(cookieFrom(await req('POST', '/api/auth/login', { email: 'dee@example.com', password: PW })));
    const { secret } = (await dee.call('POST', '/api/totp/new', {})).body;
    // Fixed once, so a 30 second boundary passing mid-test changes nothing.
    const step = Math.floor(Date.now() / 30000);
    const [first, next] = [totp(secret, step), totp(secret, step + 1)];
    assert.equal((await dee.call('POST', '/api/totp', { secret, code: first, password: 'wrong-wrong-1' })).status, 400);
    assert.equal((await dee.call('POST', '/api/totp', { secret, code: 'nope', password: PW })).status, 400);
    const on = await dee.call('POST', '/api/totp', { secret, code: first, password: PW });
    assert.equal(on.body.codes.length, 8, on.text);
    assert.equal((await old.call('GET', '/api/state')).status, 401, 'sessions from before are signed out');
    assert.equal((await dee.call('GET', '/api/state')).status, 200);

    const login = code => req('POST', '/api/auth/login', { email: 'dee@example.com', password: PW, code });
    const asked = await login();
    assert.deepEqual([asked.body, asked.headers.get('set-cookie')], [{ totp: true }, null], 'the password alone is not enough');
    assert.equal((await login('')).status, 401);
    assert.equal((await login(first)).status, 401, 'the code used to turn it on is spent');
    assert.equal((await login(next)).status, 200);
    assert.equal((await login(next)).status, 401, 'codes work once');
    assert.equal((await login(on.body.codes[0].toLowerCase())).status, 200);
    assert.equal((await login(on.body.codes[0])).status, 401, 'so do recovery codes');

    const id = (await dee.state()).me;
    assert.ok(!('totp' in (await dee.state()).members[0]), 'only admins see who uses it');
    const link = (await owner.call('POST', `/api/members/${id}/reset`)).body.path.split('/').pop();
    const joined = await req('POST', '/api/auth/join', { token: link, password: PW });
    assert.deepEqual([joined.body, joined.headers.get('set-cookie')], [{ totp: true }, null], 'a reset link does not skip the code');

    assert.equal((await bea.call('DELETE', `/api/members/${id}/totp`)).status, 403);
    assert.equal((await owner.call('DELETE', `/api/members/${(await owner.state()).me}/totp`)).status, 403);
    assert.equal((await owner.state()).members.find(m => m.id === id).totp, true);
    assert.equal((await owner.call('DELETE', `/api/members/${id}/totp`)).status, 200);
    assert.equal((await login()).body.ok, true);
  });

  test('turning two-factor off needs the password and a code, and guesses run out', async () => {
    const eve = await join('Member', 'eve@example.com', 'Eve');
    const { secret } = (await eve.call('POST', '/api/totp/new', {})).body;
    const { codes } = (await eve.call('POST', '/api/totp', { secret, code: totp(secret, Math.floor(Date.now() / 30000)), password: PW })).body;
    const off = body => eve.call('POST', '/api/totp/off', body);
    assert.equal((await off({ password: PW })).status, 400);
    assert.equal((await off({ password: 'wrong-wrong-1', code: codes[0] })).status, 400);
    assert.equal((await off({ password: PW, code: codes[0] })).status, 200);
    assert.equal((await eve.call('GET', '/api/account')).body.totp, false);

    const again = (await eve.call('POST', '/api/totp/new', {})).body.secret;
    await eve.call('POST', '/api/totp', { secret: again, code: totp(again, Math.floor(Date.now() / 30000)), password: PW });
    for (let i = 0; i < 2; i++) {
      const five = await Promise.all(Array.from({ length: 5 }, () => off({ password: PW, code: 'x' })));
      assert.deepEqual(five.map(x => x.status), [400, 400, 400, 400, 400]); // prettier-ignore
    }
    assert.equal((await off({ password: PW, code: totp(again, Math.floor(Date.now() / 30000) + 1) })).status, 429, 'even with a good code');
  });
});

test('admins see sign-in attempts, others do not', async () => {
  await req('POST', '/api/auth/login', { email: 'nobody@example.com', password: PW });
  const { signins } = (await owner.call('GET', '/api/account')).body;
  const has = (email, result) =>
    assert.ok(
      signins.some(x => x.email === email && x.result === result && x.ip),
      `${email} ${result}`,
    );
  has('olive@example.com', 'ok');
  has('nobody@example.com', 'password');
  has('bea@example.com', 'link');
  has('dee@example.com', 'asked');
  has('dee@example.com', 'code');
  assert.equal((await bea.call('GET', '/api/account')).body.signins, undefined);
});

test('a daily backup opens as a database, and only the newest seven are kept', () => {
  const dir = path.join(h.dataDir, 'backups');
  const today = `slate-${new Date().toISOString().slice(0, 10)}.db`;
  assert.deepEqual(fs.readdirSync(dir), [today], 'made on start');
  fs.rmSync(path.join(dir, today));
  for (let d = 1; d <= 8; d++) fs.writeFileSync(path.join(dir, `slate-2020-01-0${d}.db`), '');
  fs.writeFileSync(path.join(dir, 'mine.db'), 'x');
  fs.writeFileSync(path.join(dir, today + '.part'), 'half a copy');
  h.app.db.backup();
  const left = fs.readdirSync(dir).sort();
  assert.deepEqual([left.length, left[0], left[1], left[7]], [8, 'mine.db', 'slate-2020-01-03.db', today], 'other files are left alone');
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-restore-'));
  fs.copyFileSync(path.join(dir, today), path.join(copy, 'slate.db'));
  const db = openDb(copy);
  assert.equal(db.get("SELECT name FROM members WHERE role = 'Owner'").name, 'Olive Owner');
  db.close();
  fs.rmSync(copy, { recursive: true });
});
