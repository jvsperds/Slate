/* Production entry: `npm start`. Settings come from the environment; see the README. */
import http from 'node:http';
import path from 'node:path';
import { createApp } from './app.js';

const { PORT = 3000, HOST = '127.0.0.1', DATA_DIR = 'data', APP_URL = '', TRUST_PROXY, SMTP_URL, SMTP_FROM } = process.env;
const appUrl = APP_URL.replace(/\/+$/, '');
const app = createApp({
  dataDir: path.resolve(DATA_DIR),
  dist: path.resolve(import.meta.dirname, '../dist'),
  appUrl,
  trustProxy: TRUST_PROXY === '1',
  smtp: { url: SMTP_URL, from: SMTP_FROM },
});
const base = appUrl || `http://localhost:${PORT}`;

if (process.argv[2] === 'reset-link') {
  // Way back in when the owner is locked out: node server/index.js reset-link you@example.com
  const m = app.db.get("SELECT id FROM members WHERE email = ? AND status = 'active'", process.argv[3] || '');
  console.log(m ? `${base}/#join/${app.auth.createLink(m.id, 1)}` : 'No active member has that email.');
  app.close();
  process.exit(m ? 0 : 1);
}

if (process.argv[2] === 'reset-2fa') {
  // For someone who lost both their phone and their recovery codes: node server/index.js reset-2fa you@example.com
  const m = app.db.get("SELECT id FROM members WHERE email = ? AND status = 'active'", process.argv[3] || '');
  if (m) app.auth.disableTotp(m.id);
  console.log(m ? 'Two-factor sign-in is off for that account.' : 'No active member has that email.');
  app.close();
  process.exit(m ? 0 : 1);
}

const server = http.createServer(app.handler);
server.requestTimeout = 36e5; // a large upload on a slow line; headers still have to arrive within a minute
server.listen(PORT, HOST, () => {
  console.log(`Slate is running at ${base}`);
  if (app.setupPath) console.log(`First run. Create the owner account here:\n  ${base}${app.setupPath}`);
});
for (const s of ['SIGINT', 'SIGTERM'])
  process.on(s, () => {
    server.close(() => {
      app.close();
      process.exit(0);
    });
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5000).unref();
  });
