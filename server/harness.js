/* Starts a real server on a throwaway database, for the tests. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app.js';

export const PW = 'correct-horse-1';
export const cookieFrom = r => r.headers.get('set-cookie').split(';')[0];
export const op = (c, t, id, set) => ({ c, t, id, set });

export function harness() {
  const h = { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'slate-')) };
  let server;
  h.start = async options => {
    h.app = createApp({ dataDir: h.dataDir, dist: 'dist', ...options });
    server = http.createServer(h.app.handler);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    h.base = `http://127.0.0.1:${server.address().port}`;
  };
  h.stop = async () => {
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    h.app.close();
  };
  h.end = async () => {
    await h.stop();
    fs.rmSync(h.dataDir, { recursive: true, force: true });
  };
  h.req = async (method, url, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(h.base + url, {
      method,
      body: raw ? body : body && JSON.stringify(body),
      headers: { ...(body && !raw && { 'Content-Type': 'application/json' }), ...headers },
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, body: res.headers.get('content-type')?.includes('json') && text ? JSON.parse(text) : text };
  };
  h.client = cookie => ({
    cookie,
    call: (method, url, body, extra) => h.req(method, url, body, { Cookie: cookie, ...extra }),
    sync: (...ops) => h.req('POST', '/api/sync', { ops }, { Cookie: cookie }),
    state: async () => (await h.req('GET', '/api/state', null, { Cookie: cookie })).body,
  });
  h.v1 = (key, method, url, body) => h.req(method, '/api/v1' + url, body, { Authorization: `Bearer ${key}` });
  h.setup = async () => {
    const body = { name: 'Olive Owner', email: 'olive@example.com', password: PW, code: h.app.setupPath.split('/').pop() };
    h.owner = h.client(cookieFrom(await h.req('POST', '/api/auth/setup', body)));
    return h.owner;
  };
  h.join = async (role, email, name) => {
    const { body } = await h.owner.call('POST', '/api/invites', { emails: [email], role });
    const token = body.links[0].path.split('/').pop();
    const r = await h.req('POST', '/api/auth/join', { token, name, password: PW });
    assert.equal(r.status, 200);
    return h.client(cookieFrom(r));
  };
  return h;
}
