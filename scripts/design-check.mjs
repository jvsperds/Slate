#!/usr/bin/env node
/* Visual design check (see DESIGN.md, section 9).
   Seeds a throwaway workspace, renders real pages in headless Edge or Chrome at desktop, tablet
   and phone widths, saves full-page screenshots and audits each render against the design tokens:
   horizontal overflow, off-scale spacing, type and radius, edge alignment, touch targets and
   heading order. Needs a fresh `vite build` (npm run design:check does both).

   node scripts/design-check.mjs [--pages home,project:overview] [--widths 1440,768,390] [--dark] [--out dir]
   Exit code 1 when any error is found; warnings are printed but do not fail. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { harness, op } from '../server/harness.js';

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? dflt : process.argv[i + 1];
};
const PAGES = arg('pages', 'home,overview,projects,mytasks,inbox,members,project:overview,project:list,project:board,settings').split(',');
const WIDTHS = arg('widths', '1440,768,390').split(',').map(Number);
const DARK = process.argv.includes('--dark');
const OUT = path.resolve(arg('out', '.design-check'));

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
].filter(Boolean);

if (!fs.existsSync('dist/index.html')) {
  console.error('No dist/ build. Run `npm run design:check`, or `npx vite build` first.');
  process.exit(2);
}
const exe = BROWSERS.find(p => fs.existsSync(p));
if (!exe) {
  console.error('No Chrome or Edge found. Set CHROME_PATH to a Chromium-based browser.');
  process.exit(2);
}

/* ---------- seed a realistic workspace ---------- */
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function seed(h) {
  const owner = await h.setup();
  await h.join('Member', 'ana@example.com', 'Ana Mendez');
  await h.join('Member', 'ravi@example.com', 'Ravi Kumar');
  const st = await owner.state();
  const [me, ana, ravi] = ['olive@example.com', 'ana@example.com', 'ravi@example.com'].map(e => st.members.find(m => m.email === e).id);
  const team = st.teams[0].id;
  const proj = (id, key, name, set) => op('projects', 'add', id, { key, name, team, lead: me, members: [me, ana, ravi], ...set });
  const ok = r => {
    if (r.status !== 200) throw new Error(`seed failed: ${r.status} ${r.text}`);
  };
  ok(
    await owner.sync(
      proj('p1', 'WEB', 'Website redesign', {
        status: 'active',
        color: 'indigo',
        start: day(-40),
        due: day(36),
        desc: 'Rebuild the marketing site on the new design system: a faster homepage, a clearer pricing page and a navigation that works on phones.',
        phases: [
          { id: 'f1', name: 'Discovery', start: day(-40), end: day(-20) },
          { id: 'f2', name: 'Design', start: day(-19), end: day(4) },
          { id: 'f3', name: 'Build', start: day(5), end: day(36) },
        ],
      }),
      proj('p2', 'APP', 'Mobile app v2', { status: 'risk', color: 'violet', start: day(-30), due: day(12) }),
      proj('p3', 'MKT', 'Q1 marketing launch with a deliberately long project name', { status: 'planning', color: 'teal', due: day(70) }),
    ),
  );
  const T = [
    ['p1', 'Ship hero section copy', 'progress', me, 0, 'high', 'f2', '4h'],
    ['p1', 'QA pricing page', 'review', ana, 3, 'medium', 'f2', '2h'],
    ['p1', 'Hand off icon set', 'todo', ravi, 10, 'low', 'f3', '1d'],
    ['p1', 'Write launch FAQ', 'todo', me, 15, 'medium', 'f3', null],
    ['p1', 'Audit navigation breakpoints on small phones and tablets in both orientations', 'backlog', null, null, 'none', 'f3', null],
    ['p1', 'Hero illustration', 'done', ana, -6, 'medium', 'f1', '6h'],
    ['p1', 'Stakeholder interviews', 'done', me, -25, 'high', 'f1', '1d'],
    ['p1', 'Fix footer contrast', 'todo', me, -2, 'urgent', 'f2', '1h'],
    ['p2', 'Fix iOS login crash', 'progress', ravi, 0, 'urgent', null, '3h'],
    ['p2', 'Offline sync spec', 'todo', me, 1, 'high', null, null],
    ['p2', 'Push notification settings', 'backlog', ana, -4, 'medium', null, '2h'],
    ['p2', 'Release notes', 'done', me, -1, 'low', null, null],
    ['p3', 'Draft launch email', 'todo', ana, 5, 'medium', null, null],
    ['p3', 'Book webinar slot', 'todo', me, 6, 'low', null, null],
  ];
  ok(
    await owner.sync(
      ...T.map(([project, title, status, assignee, due, priority, phase, estimate], i) =>
        op('tasks', 'add', 't' + i, { project, title, status, assignee, due: due == null ? null : day(due), priority, phase, estimate }),
      ),
    ),
  );
  return { owner, key: { p1: 'WEB' } };
}

/* ---------- minimal DevTools protocol client ---------- */
async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slate-shot-'));
  const proc = spawn(
    exe,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${dir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = path.join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await new Promise(r => setTimeout(r, 100));
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
  let n = 0;
  const pending = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error.message));
    else p.res(m.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      pending.set(++n, { res, rej });
      ws.send(JSON.stringify({ id: n, method, params, sessionId }));
    });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params) => send(method, params, sessionId);
  const close = () => {
    ws.close();
    proc.kill();
    setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 500);
  };
  return { s, close };
}

/* ---------- the audit that runs inside the page ---------- */
function audit(width) {
  const css = getComputedStyle(document.documentElement);
  const tok = prefix =>
    new Set(
      [...document.styleSheets]
        .flatMap(sh => {
          try {
            return [...sh.cssRules];
          } catch {
            return [];
          }
        })
        .filter(r => r.selectorText === ':root')
        .flatMap(r => [...r.style])
        .filter(p => p.startsWith(prefix))
        .map(p => parseFloat(css.getPropertyValue(p)))
        .filter(v => !Number.isNaN(v)),
    );
  const SPACE = tok('--space-');
  const FS = tok('--fs');
  const R = tok('--r-').add(parseFloat(css.getPropertyValue('--r')));
  const out = [];
  const name = el =>
    el.tagName.toLowerCase() +
    (el.id ? '#' + el.id : '') +
    [...el.classList]
      .slice(0, 2)
      .map(c => '.' + c)
      .join('');
  const seen = new Set();
  const add = (level, rule, el, msg) => {
    const k = rule + name(el) + msg;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ level, rule, el: name(el), msg });
  };
  const visible = el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const root = document.querySelector('.main') || document.body;
  const els = [...root.querySelectorAll('*')].filter(el => !el.closest('svg') && visible(el));

  // 1. Nothing may push the page wider than the viewport.
  if (document.documentElement.scrollWidth > innerWidth + 1)
    add('error', 'overflow', document.documentElement, `page scrolls sideways: ${document.documentElement.scrollWidth}px in a ${innerWidth}px viewport`);
  const clips = el => {
    for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true;
    return false;
  };
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.right > innerWidth + 1 && !clips(el) && getComputedStyle(el).position !== 'fixed')
      add('error', 'overflow', el, `right edge at ${Math.round(r.right)}px, viewport ${innerWidth}px`);
  }
  // 2. Spacing, type and radius come from the token scales (0 and 1px hairlines allowed).
  const offScale = (v, set) => v !== 0 && Math.abs(v) !== 1 && !set.has(Math.abs(v));
  for (const el of els) {
    const cs = getComputedStyle(el);
    for (const p of [
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'marginTop',
      'marginRight',
      'marginBottom',
      'marginLeft',
      'rowGap',
      'columnGap',
    ]) {
      const v = parseFloat(cs[p]);
      // Above 80px is page layout (bottom clearance), not component spacing; auto margins compute to fractions.
      if (Number.isNaN(v) || Math.abs(v) > 80 || !Number.isInteger(v)) continue;
      if (offScale(v, SPACE)) add('warn', 'spacing', el, `${p} ${cs[p]} is not on the spacing scale`);
    }
    const fs = parseFloat(cs.fontSize);
    // Avatar initials scale with the avatar (em), so they sit outside the type scale on purpose.
    if (!el.closest('.av') && el.childNodes.length && [...el.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()) && !FS.has(fs))
      add('warn', 'type', el, `font-size ${cs.fontSize} is not on the type scale`);
    for (const p of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']) {
      if (cs[p].includes('%')) continue;
      const v = parseFloat(cs[p]);
      if (v && !R.has(v) && v < 999) add('warn', 'radius', el, `${p} ${cs[p]} is not a radius token`);
    }
  }
  // 3. Top-level blocks of a page share one left edge.
  const page = document.querySelector('.page');
  if (page) {
    const kids = [...page.children].filter(visible);
    const lefts = [...new Set(kids.map(k => Math.round(k.getBoundingClientRect().left)))];
    if (lefts.length > 1) add('warn', 'alignment', page, `page blocks start at ${lefts.join(', ')}px instead of one edge`);
  }
  // 4. Touch targets on phones: 24px is the hard floor (WCAG 2.5.8); 44px is the HIG/Fluent target.
  if (width < 768) {
    for (const el of els.filter(e => e.matches('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [data-a]'))) {
      // A span inside a row that is itself the target does not need its own 24px box.
      if (!el.matches('a[href], button, input, select, textarea') && el.parentElement?.closest('[data-a], button, a[href]')) continue;
      // Inline text links are exempt (WCAG 2.5.8), and visually hidden native controls are not targets.
      const ecs = getComputedStyle(el);
      if (ecs.display === 'inline' || ecs.opacity === '0') continue;
      // A link inside a clickable row that is itself big enough shares the row's target.
      const host = el.parentElement?.closest('[data-a]');
      if (host && host.getBoundingClientRect().height >= 24) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) add('warn', 'touch', el, `target ${Math.round(r.width)}x${Math.round(r.height)}px is under 24px`);
    }
  }
  // 5. One h1, and heading levels do not skip.
  const hs = [...document.querySelectorAll('h1, h2, h3, h4')].filter(visible);
  if (hs.filter(h => h.tagName === 'H1').length > 1) add('warn', 'headings', document.body, 'more than one visible h1');
  hs.forEach((h, i) => i && +h.tagName[1] > +hs[i - 1].tagName[1] + 1 && add('warn', 'headings', h, `${h.tagName} follows ${hs[i - 1].tagName}`));
  return out;
}

/* ---------- run ---------- */
const h = harness();
await h.start();
const { owner, key } = await seed(h);
const browser = await launch();
const { s } = browser;
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
await s('Page.enable');
await s('Runtime.enable');
await s('Network.enable');
await s('Network.setCookie', { name: 'slate_session', value: owner.cookie.split('=')[1], url: h.base });
await s('Emulation.setEmulatedMedia', {
  features: [
    { name: 'prefers-color-scheme', value: DARK ? 'dark' : 'light' },
    { name: 'prefers-reduced-motion', value: 'reduce' },
  ],
});
const evaluate = async expr => (await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
const hashOf = p => (p.startsWith('project:') ? `#project/${key.p1}/${p.split(':')[1]}` : `#${p}`);
const report = [];
for (const width of WIDTHS) {
  const mobile = width < 768;
  for (const p of PAGES) {
    await s('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile });
    await s('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    // Phones have no hover and a coarse pointer, so touch-only CSS applies as on a real device.
    await s('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: DARK ? 'dark' : 'light' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
        { name: 'hover', value: mobile ? 'none' : 'hover' },
        { name: 'pointer', value: mobile ? 'coarse' : 'fine' },
      ],
    });
    await s('Page.navigate', { url: `${h.base}/?check=${width}${hashOf(p)}` });
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      await new Promise(r => setTimeout(r, 100));
      ready = await evaluate(`!!document.querySelector('.page, .page-x, .auth') && !document.querySelector('.sk')`);
    }
    await new Promise(r => setTimeout(r, 300));
    // Grow the viewport to the scrolled height so the screenshot shows the whole page.
    const full = await evaluate(
      `(() => { const p = document.querySelector('.page'); let sc = p; while (sc && sc !== document.body && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement; const extra = sc && sc !== document.body ? sc.scrollHeight - sc.clientHeight : 0; return Math.min(6000, Math.max(900, document.documentElement.scrollHeight + extra)); })()`,
    );
    await s('Emulation.setDeviceMetricsOverride', { width, height: full, deviceScaleFactor: 1, mobile });
    await new Promise(r => setTimeout(r, 200));
    const issues = await evaluate(`(${audit})(${width})`);
    const file = `${p.replace(':', '-')}-${width}.png`;
    const { data } = await s('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(data, 'base64'));
    report.push({ page: p, width, file, issues: issues || [] });
  }
}
browser.close();
await h.end();

const all = report.flatMap(r => r.issues.map(i => ({ ...i, page: r.page, width: r.width })));
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
const lines = [`# Design check (${DARK ? 'dark' : 'light'})`, '', `Screenshots: ${OUT}`, ''];
for (const r of report) {
  lines.push(`## ${r.page} @ ${r.width}px  (${r.file})`);
  lines.push(...(r.issues.length ? r.issues.map(i => `- ${i.level.toUpperCase()} ${i.rule}: ${i.el} — ${i.msg}`) : ['- clean']));
  lines.push('');
}
fs.writeFileSync(path.join(OUT, 'report.md'), lines.join('\n'));
const errors = all.filter(i => i.level === 'error').length;
console.log(`${report.length} renders, ${errors} errors, ${all.length - errors} warnings. Report: ${path.join(OUT, 'report.md')}`);
process.exit(errors ? 1 : 0);
