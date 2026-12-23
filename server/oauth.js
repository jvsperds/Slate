/* OAuth 2.1 for MCP clients that sign people in instead of using an API key: Claude, ChatGPT, Codex, Gemini. Dynamic client registration, an
   authorization code with PKCE, and refresh tokens. An access token is an API key that lasts an hour and only opens /mcp. */
import crypto from 'node:crypto';
import { HttpError, newId, secret, sha } from './auth.js';

const HOUR = 36e5;
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
export class OauthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const okRedirect = r => {
  if (typeof r !== 'string' || r.length > 500 || !URL.canParse(r)) return false;
  const u = new URL(r);
  return !u.hash && (u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL.includes(u.hostname)));
};
/* An app on the person's own machine may listen on any port (RFC 8252). */
const plain = r => {
  const u = new URL(r);
  if (u.protocol === 'http:') u.port = '';
  return u.href;
};

export function createOauth(db) {
  const codes = new Map(); // shortcut: in memory, so a restart during sign-in means starting it again
  const clientOf = id => (typeof id === 'string' && db.row('oauth_clients', id)) || null;

  /* The app and address a request names, once both are known to belong together. */
  function check(q) {
    const c = clientOf(q.client_id);
    if (!c) throw new HttpError(400, 'Slate does not know this app. Remove the connection in the app and add it again');
    if (!okRedirect(q.redirect_uri) || !c.redirects.some(r => plain(r) === plain(q.redirect_uri)))
      throw new HttpError(400, 'This app asked to send you to an address it did not register');
    if (q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(q.code_challenge || ''))
      throw new HttpError(400, 'This app sent a request that Slate does not support');
    return { name: c.name, host: new URL(q.redirect_uri).host };
  }
  function tokens(row) {
    const access = 'slate_' + secret();
    const refresh = secret();
    const set = { hash: sha(access), refresh: sha(refresh), expires: Date.now() + HOUR };
    if (row.id) db.update('api_keys', row.id, set);
    else db.insert('api_keys', { id: newId('k'), created: Date.now(), ...row, ...set });
    return { access_token: access, token_type: 'Bearer', expires_in: HOUR / 1000, refresh_token: refresh };
  }
  return {
    resource: site => ({ resource: `${site}/mcp`, authorization_servers: [site], bearer_methods_supported: ['header'] }),
    server: site => ({
      issuer: site,
      authorization_endpoint: `${site}/oauth/authorize`,
      token_endpoint: `${site}/oauth/token`,
      registration_endpoint: `${site}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true,
    }),
    register(b) {
      const redirects = b.redirect_uris;
      if (!Array.isArray(redirects) || !redirects.length || redirects.length > 10 || !redirects.every(okRedirect))
        throw new OauthError('invalid_redirect_uri', 'redirect_uris must be https addresses, or http on this computer');
      const name = (typeof b.client_name === 'string' && b.client_name.trim().slice(0, 80)) || new URL(redirects[0]).host;
      const id = newId('o');
      db.insert('oauth_clients', { id, name, redirects, created: Date.now() });
      return {
        client_id: id,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: name,
        redirect_uris: redirects,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      };
    },
    check,
    /* The person's answer. Returns where to send the browser. `iss` proves which server answered (RFC 9207). */
    answer(user, q, allow, readonly, site) {
      check(q);
      const to = new URL(q.redirect_uri);
      if (allow) {
        const code = secret();
        for (const [k, c] of codes) if (c.expires < Date.now()) codes.delete(k);
        codes.set(sha(code), { client: q.client_id, redirect: q.redirect_uri, challenge: q.code_challenge, user, readonly, expires: Date.now() + 5 * 6e4 });
        to.searchParams.set('code', code);
      } else to.searchParams.set('error', 'access_denied');
      to.searchParams.set('iss', site);
      if (typeof q.state === 'string') to.searchParams.set('state', q.state);
      return to.href;
    },
    token(f) {
      const c = clientOf(f.client_id);
      if (!c) throw new OauthError('invalid_client', 'Unknown client_id');
      if (f.grant_type === 'authorization_code') {
        const key = sha(f.code || '');
        const g = codes.get(key);
        codes.delete(key); // one try
        const proof = crypto
          .createHash('sha256')
          .update(f.code_verifier || '')
          .digest('base64url');
        if (!g || g.expires < Date.now() || g.client !== c.id || g.redirect !== f.redirect_uri || g.challenge !== proof)
          throw new OauthError('invalid_grant', 'The code is wrong, used or expired');
        if (db.row('members', g.user)?.status !== 'active') throw new OauthError('invalid_grant', 'This person has no access');
        db.update('oauth_clients', c.id, { used: true });
        return tokens({ user: g.user, name: c.name, readonly: g.readonly, client: c.id });
      }
      if (f.grant_type === 'refresh_token') {
        const row = db.get(
          "SELECT k.* FROM api_keys k JOIN members m ON m.id = k.user WHERE k.refresh = ? AND k.client = ? AND m.status = 'active'",
          sha(f.refresh_token || ''),
          c.id,
        );
        if (!row) throw new OauthError('invalid_grant', 'The refresh token is wrong, used or revoked');
        return tokens(row);
      }
      throw new OauthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
    },
  };
}
