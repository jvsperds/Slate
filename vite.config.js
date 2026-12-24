import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { icons as lucide } from 'lucide';
import { createApp } from './server/app.js';

/* `virtual:icons` exports only the Lucide icons the source actually names, as inline SVG markup,
   so the bundle carries ~170 icons instead of the full set. Any quoted kebab-case token in src/
   that matches a Lucide icon name is included. */
function lucideSubset() {
  const id = 'virtual:icons',
    resolved = '\0' + id;
  const walk = dir =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : /\.js$/.test(e.name) ? [p] : [];
    });
  const pascal = n =>
    n
      .split('-')
      .map(p => p[0].toUpperCase() + p.slice(1))
      .join('');
  return {
    name: 'lucide-subset',
    resolveId: s => (s === id ? resolved : null),
    load(s) {
      if (s !== resolved) return null;
      const text = walk(path.resolve('src'))
        .map(f => fs.readFileSync(f, 'utf8'))
        .join('\n');
      const names = [...new Set([...text.matchAll(/['"`]([a-z][a-z0-9]*(?:-[a-z0-9]+)*)['"`]/g)].map(m => m[1]))].filter(n => lucide[pascal(n)]).sort();
      const out = {};
      for (const n of names) {
        let node = lucide[pascal(n)];
        if (node[0] === 'svg') node = node[2];
        out[n] = node
          .map(
            ([t, a]) =>
              `<${t} ${Object.entries(a)
                .filter(([k]) => k !== 'key')
                .map(([k, v]) => `${k}="${v}"`)
                .join(' ')}/>`,
          )
          .join('');
      }
      return `export const ICONS = ${JSON.stringify(out)};`;
    },
  };
}

/* `npm run dev` serves the API from the same process, with the same data folder as `npm start`. */
function apiServer() {
  return {
    name: 'api-server',
    apply: 'serve',
    configureServer(server) {
      const app = createApp({
        dataDir: path.resolve(process.env.DATA_DIR || 'data'),
        appUrl: process.env.APP_URL,
        smtp: { url: process.env.SMTP_URL, from: process.env.SMTP_FROM },
      });
      server.middlewares.use(app.handler);
      server.httpServer?.once('close', () => app.close());
      if (app.setupPath)
        server.httpServer?.once('listening', () =>
          console.log(`\n  First run. Create the owner account: http://localhost:${server.config.server.port}${app.setupPath}\n`),
        );
    },
  };
}

export default defineConfig({
  plugins: [lucideSubset(), apiServer()],
  // The database lives in the project folder by default; the last patterns keep the dev server from handing it and the uploads out.
  server: { port: 5173, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.db*', '**/data/files/**'] } },
});
