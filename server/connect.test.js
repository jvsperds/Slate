/* Partial refresh, OAuth for MCP clients, and GitHub pull requests. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { harness, op } from './harness.js';
import { taskKeys } from './github.js';

const h = harness();
let owner, bea, gus;
before(async () => {
  await h.start();
  owner = await h.setup();
  bea = await h.join('Member', 'bea@example.com', 'Bea');
  gus = await h.join('Guest', 'gus@example.com', 'Gus');
});
after(() => h.end());

test('a partial refresh always ends in the same state as a full one', async () => {
  const stable = s => {
    const o = {};
    for (const [k, v] of Object.entries(s)) o[k] = Array.isArray(v) ? Object.fromEntries(v.map(({ last, ...x }) => [x.id, x])) : v; // `last` counts minutes
    return o;
  };
  const people = [owner, bea, gus];
  const mine = await Promise.all(people.map(p => p.state()));
  const ids = mine.map(s => s.me);
  const refresh = async i => {
    const s = (await people[i].call('GET', `/api/state?since=${mine[i].v}`)).body;
    if (!s.user) return assert.deepEqual(s, { v: mine[i].v });
    assert.ok(s.rows, 'only the rows that differ');
    const { rows, ...next } = s;
    for (const k of Object.keys(mine[i])) if (Array.isArray(mine[i][k]) && k !== 'former') next[k] = mine[i][k];
    for (const { c, id, row } of rows) next[c] = [...next[c].filter(x => x.id !== id), ...(row ? [row] : [])];
    mine[i] = next;
    return rows;
  };
  await owner.sync(
    op('projects', 'add', 'p1', { name: 'Web Site' }),
    op('tasks', 'add', 't1', { project: 'p1', title: 'A' }),
    op('tasks', 'add', 't2', { project: 'p1', title: 'B' }),
  );
  const steps = [
    op('tasks', 'set', 't1', { title: 'New', assignee: ids[1] }),
    op('comments', 'add', 'c1', { task: 't1', text: 'hi @Bea' }),
    op('projects', 'set', 'p1', { access: 'private' }),
    op('tasks', 'set', 't2', { title: 'Hidden' }),
    op('projects', 'set', 'p1', { access: 'workspace', members: [ids[0], ids[2]] }),
    op('tasks', 'del', 't2'),
    op('tasks', 'add', 't2', { project: 'p1', title: 'Hidden' }),
    op('labels', 'del', 'bug'),
    op('members', 'set', ids[1], { role: 'Admin' }),
    op('projects', 'set', 'p1', { members: [ids[0]] }),
  ];
  for (const [n, step] of steps.entries()) {
    assert.equal((await owner.sync(step)).status, 200);
    for (const i of [0, 1, 2]) {
      if ((n + i) % 3 === 2) continue; // someone who misses a round catches up later
      await refresh(i);
      assert.deepEqual(stable(mine[i]), stable(await people[i].state()), `person ${i} after step ${n}`);
    }
  }
  for (const i of [0, 1, 2]) await refresh(i);
  await owner.sync(op('tasks', 'set', 't1', { title: 'Small' }));
  const rows = await refresh(0);
  assert.ok(rows.length < 6, 'one edit sends a handful of rows');
  await h.stop();
  await h.start();
  await owner.sync(op('tasks', 'set', 't1', { title: 'After' }));
  assert.ok((await owner.call('GET', `/api/state?since=${mine[0].v}`)).body.tasks, 'a restarted server sends everything once');
  assert.ok((await owner.call('GET', '/api/state?since=99999')).body.tasks, 'so does one restored from an older backup');
});

test('OAuth: register, consent, code with PKCE, MCP only, refresh, revoke', async () => {
  const form = f => h.req('POST', '/oauth/token', Buffer.from(new URLSearchParams(f).toString()), { 'Content-Type': 'application/x-www-form-urlencoded' });
  const rpc = token =>
    h.req(
      'POST',
      '/mcp',
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_project', arguments: { name: 'By app' } } },
      token && { Authorization: `Bearer ${token}` },
    );
  const denied = await rpc();
  assert.equal(denied.status, 401);
  const about = /resource_metadata="([^"]+)"/.exec(denied.headers.get('www-authenticate'))[1];
  const resource = (await h.req('GET', new URL(about).pathname)).body;
  assert.equal(resource.resource, h.base + '/mcp');
  const server = (await h.req('GET', '/.well-known/oauth-authorization-server')).body;
  assert.deepEqual([server.issuer, server.code_challenge_methods_supported], [resource.authorization_servers[0], ['S256']]);

  const redirect = 'https://claude.example/callback?x=1';
  for (const bad of ['http://evil.example/', 'javascript:alert(1)', 'https://a.example/#f', 5])
    assert.equal((await h.req('POST', '/oauth/register', { redirect_uris: [bad] })).body.error, 'invalid_redirect_uri');
  const app = await h.req('POST', '/oauth/register', { client_name: 'Claude', redirect_uris: [redirect, 'http://127.0.0.1/cb'] });
  assert.equal(app.status, 201);
  const client_id = app.body.client_id;
  const verifier = crypto.randomBytes(32).toString('base64url');
  const query = {
    client_id,
    redirect_uri: redirect,
    response_type: 'code',
    state: 's&1',
    code_challenge_method: 'S256',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
  };
  const ask = (o, who = owner) => who.call('POST', '/api/oauth/authorize', { query, ...o });

  assert.equal((await h.req('POST', '/api/oauth/authorize', { query, allow: true })).status, 401);
  assert.deepEqual((await ask({})).body, { name: 'Claude', host: 'claude.example' });
  for (const bad of [
    { client_id: 'nope' },
    { redirect_uri: 'https://evil.example/' },
    { code_challenge_method: 'plain' },
    { code_challenge: '' },
    { response_type: 'token' },
  ])
    assert.equal((await ask({ query: { ...query, ...bad }, allow: true })).status, 400);
  assert.equal((await ask({ query: { ...query, redirect_uri: 'http://127.0.0.1:5123/cb' } })).status, 200, 'any port on their own machine');
  const no = new URL((await ask({ allow: false })).body.to).searchParams;
  assert.deepEqual([no.get('error'), no.get('iss')], ['access_denied', server.issuer]);

  const grant = async o => {
    const to = new URL((await ask({ allow: true, ...o })).body.to);
    assert.deepEqual([to.origin, to.searchParams.get('x'), to.searchParams.get('state')], ['https://claude.example', '1', 's&1']);
    assert.equal(to.searchParams.get('iss'), server.issuer, 'ChatGPT, Codex and Gemini CLI compare these exactly');
    return { grant_type: 'authorization_code', client_id, redirect_uri: redirect, code: to.searchParams.get('code'), code_verifier: verifier };
  };
  assert.equal((await form({ ...(await grant()), code_verifier: 'wrong' })).body.error, 'invalid_grant');
  const g = await grant();
  const first = (await form(g)).body;
  assert.equal((await form(g)).body.error, 'invalid_grant', 'a code works once');
  assert.match((await rpc(first.access_token)).body.result.content[0].text, /By app/);
  assert.equal((await h.v1(first.access_token, 'GET', '/me')).status, 401, 'nothing but MCP');

  const renew = t => form({ grant_type: 'refresh_token', client_id, refresh_token: t });
  const second = (await renew(first.refresh_token)).body;
  assert.equal((await renew(first.refresh_token)).body.error, 'invalid_grant', 'a refresh token works once');
  assert.equal((await rpc(first.access_token)).status, 401);
  assert.equal((await rpc(second.access_token)).status, 200);
  h.app.db.run('UPDATE api_keys SET expires = 1 WHERE client IS NOT NULL');
  assert.equal((await rpc(second.access_token)).status, 401, 'expired');
  const third = (await renew(second.refresh_token)).body;
  assert.equal((await rpc(third.access_token)).status, 200);

  const ro = (await form(await grant({ readonly: true }))).body;
  assert.equal((await rpc(ro.access_token)).body.result?.isError ?? true, true, 'read only stays read only');
  const keys = (await owner.call('GET', '/api/account')).body.keys.filter(k => k.client);
  assert.deepEqual(keys.map(k => [k.name, k.readonly]).sort(), [['Claude', false], ['Claude', true]]); // prettier-ignore
  for (const k of keys) await owner.call('DELETE', `/api/keys/${k.id}`);
  assert.equal((await rpc(third.access_token)).status, 401);
  assert.equal((await renew(third.refresh_token)).body.error, 'invalid_grant');
});

test('OAuth accepts the requests ChatGPT, the Gemini app and local apps make', async () => {
  const google = ['oauth-redirect', 'oauth-redirect-sandbox', 'oauth-redirect-test'].flatMap(x =>
    ['r', 'a'].map(y => `https://${x}.googleusercontent.com/${y}/user_bound_custom-mcp`),
  );
  const callers = [
    { name: 'ChatGPT', uris: ['https://chatgpt.com/connector_platform_oauth_redirect'], method: 'client_secret_post' },
    { name: 'Gemini', uris: google, state: 's'.repeat(1400) },
    { name: 'Local', uris: ['http://localhost:1234/callback'] },
  ];
  assert.equal((await h.req('HEAD', '/mcp')).status, 401, 'Gemini asks with HEAD first');
  for (const { name, uris, method, state = 'x' } of callers) {
    const reg = await h.req('POST', '/oauth/register', {
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: method,
      grant_types: ['authorization_code', 'refresh_token'],
      scope: 'offline_access',
    });
    assert.deepEqual([reg.status, reg.body.token_endpoint_auth_method], [201, 'none'], name);
    const query = {
      client_id: reg.body.client_id,
      redirect_uri: uris[0],
      response_type: 'code',
      state,
      resource: h.base + '/mcp',
      scope: 'offline_access',
      code_challenge_method: 'S256',
      code_challenge: crypto.createHash('sha256').update('v'.repeat(43)).digest('base64url'),
    };
    const to = new URL((await owner.call('POST', '/api/oauth/authorize', { query, allow: true })).body.to);
    assert.deepEqual([to.origin + to.pathname, to.searchParams.get('state')], [uris[0], state]);
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: query.client_id,
      redirect_uri: uris[0],
      code: to.searchParams.get('code'),
      code_verifier: 'v'.repeat(43),
      resource: query.resource,
    });
    const got = await h.req('POST', '/oauth/token', Buffer.from(form.toString()), { 'Content-Type': 'application/x-www-form-urlencoded' });
    assert.equal(got.status, 200, name);
    h.app.db.run('UPDATE oauth_clients SET created = 1');
    h.app.db.purge();
    assert.ok(h.app.db.row('oauth_clients', query.client_id), 'a registration in use is kept');
  }
});

test('GitHub: a merged pull request completes the tasks it names, once', async () => {
  assert.equal((await gus.call('POST', '/api/github/secret', {})).status, 403);
  const { secret } = (await owner.call('POST', '/api/github/secret', {})).body;
  await owner.sync(
    op('projects', 'add', 'pg', { name: 'Repo', key: 'GH' }),
    ...[1, 2, 3].map(n => op('tasks', 'add', 'g' + n, { project: 'pg', title: 'G' + n })),
  );
  const send = (pr, { key = secret, event = 'pull_request' } = {}) => {
    const body = Buffer.from(
      JSON.stringify({
        repository: { full_name: 'o/r', default_branch: 'main' },
        pull_request: {
          html_url: 'https://github.com/o/r/pull/5',
          number: 5,
          title: 'Fix login (GH-1)',
          state: 'open',
          merged: false,
          body: 'See GH-3. Closes GH-2',
          head: { ref: 'x' },
          base: { ref: 'main' },
          ...pr,
        },
      }),
    );
    const sig = 'sha256=' + crypto.createHmac('sha256', key).update(body).digest('hex');
    return h.req('POST', '/api/github', body, { 'Content-Type': 'application/json', 'X-GitHub-Event': event, 'X-Hub-Signature-256': sig });
  };
  const seen = async () => {
    const s = await owner.state();
    return ['g1', 'g2', 'g3'].map(id => s.tasks.find(t => t.id === id)).map(t => `${t.status} ${t.prs.map(p => p.state)}`);
  };
  assert.equal((await send({}, { key: 'wrong' })).status, 401);
  assert.equal((await send({}, { event: 'ping' })).status, 200);
  assert.equal((await send({})).status, 200);
  assert.deepEqual(await seen(), ['todo open', 'todo open', 'todo ']);
  await send({ state: 'closed', merged: true, base: { ref: 'release' } });
  assert.deepEqual(await seen(), ['todo merged', 'todo merged', 'todo '], 'merged, but not into the default branch');
  const other = { html_url: 'https://github.com/o/r/pull/6', number: 6, state: 'closed', merged: true };
  await send(other);
  assert.deepEqual(await seen(), ['done merged,merged', 'done merged,merged', 'todo ']);
  await owner.sync(op('tasks', 'set', 'g1', { status: 'todo', prs: [] }));
  await send(other);
  assert.deepEqual((await seen())[0], 'todo merged,merged', 'a repeated event leaves a reopened task open');
  assert.ok(!JSON.stringify(await owner.state()).includes(secret));
  await owner.call('DELETE', '/api/github/secret');
  assert.equal((await send({})).status, 401);
  assert.deepEqual(taskKeys({ title: 'WEB-1: x', head: { ref: 'feat/web-22-login' }, body: 'fixes: API-3, mentions API-4 and prefixes API-5' }), [
    'WEB-1',
    'WEB-22',
    'API-3',
  ]);
});
