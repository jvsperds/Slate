#!/usr/bin/env node
/* Fails when CSS or an inline style sets spacing, radius, font size or a control height with a raw
   value instead of a design token (DESIGN.md, section 3). Dimensions must sit on the 4px grid
   (2px below 16px). Exempt one line with a comment: token-exempt: <reason>. */
import fs from 'node:fs';
import path from 'node:path';

const files = [];
const walk = d =>
  fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(css|js)$/.test(e.name) && !/\.test\.js$/.test(e.name) && e.name !== 'tokens.css') files.push(p);
  });
walk('src');

const DECL =
  /(?<![\w-])((?:min-|max-)?(?:height|width)|flex-basis|padding(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|gap|row-gap|column-gap|font-size|border(?:-(?:top|bottom)-(?:left|right))?-radius)\s*:\s*([^;"'`}{\n]+)/g;
const PX = /(-?\d+(?:\.\d+)?)px\b/g;
const problems = [];

function check(prop, val, where) {
  for (const [, raw] of val.matchAll(PX)) {
    const v = Math.abs(+raw);
    if (v === 0 || v === 1) continue; // hairline offsets
    if (/^(padding|margin|gap|row-gap|column-gap)/.test(prop)) {
      if (v <= 80) problems.push(`${where}: ${prop}: ${val.trim()} -> use var(--space-*)`);
    } else if (prop === 'font-size') {
      if (v >= 10) problems.push(`${where}: font-size ${raw}px -> use var(--fs*)`);
    } else if (prop.includes('radius')) {
      problems.push(`${where}: ${prop} ${raw}px -> use var(--r*)`);
    } else if (v > 2 && (v < 16 ? v % 2 : v % 4)) {
      problems.push(`${where}: ${prop} ${raw}px is off the ${v < 16 ? 2 : 4}px grid`);
    }
  }
}

for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (line.includes('token-exempt') || /@(media|container)\b/.test(line)) return;
    const where = `${f.replaceAll('\\', '/')}:${i + 1}`;
    const chunks = f.endsWith('.js') ? [...line.matchAll(/style="[^"]*"|style='[^']*'/g)].map(m => m[0]) : [line];
    for (const c of chunks) for (const [, prop, val] of c.matchAll(DECL)) check(prop, val, where);
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} raw values. Use the tokens in src/styles/tokens.css (see DESIGN.md).`);
  process.exit(1);
}
console.log(`Tokens OK: ${files.length} files checked.`);
