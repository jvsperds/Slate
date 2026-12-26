#!/usr/bin/env node
/* Enforces the frontend design workflow (DESIGN.md, section 9) for Claude Code sessions.
   pre  (PreToolUse Edit|Write|MultiEdit): before the first frontend edit of a session, tell the agent to read DESIGN.md.
   post (PostToolUse Edit|Write|MultiEdit): remember when a frontend file last changed.
   stop (Stop): block the end of the turn while frontend files changed after the last design check. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const mode = process.argv[2];
let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  process.exit(0);
}
const dir = path.join(os.tmpdir(), 'slate-design-guard');
const file = path.join(dir, `${String(input.session_id || 'none').replace(/[^\w-]/g, '')}.json`);
const state = (() => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
})();
const save = () => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
};
const say = (event, text) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }));

const home = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const target = path.resolve(home, input.tool_input?.file_path || '');
// The checkout the file is in: work happens in Git worktrees, outside the project folder the session started in.
let root = path.dirname(target);
while (!fs.existsSync(path.join(root, 'scripts', 'design-check.mjs')) && root !== path.dirname(root)) root = path.dirname(root);
const rel = path.relative(root, target).replaceAll('\\', '/');
const frontend = /^(src\/.+\.(css|js)|index\.html)$/.test(rel) && !/\.test\.js$/.test(rel);

if (mode === 'pre' && frontend && !state.briefed) {
  state.briefed = true;
  save();
  say(
    'PreToolUse',
    'Frontend change in Slate: follow the frontend-design-check skill. Read DESIGN.md first and use only the tokens in src/styles/tokens.css for spacing, radius, font size and control heights. After the change, run `npm run design:check`, open the screenshots for the pages you touched at 1440, 768 and 390px, and fix alignment, whitespace, hierarchy and mobile issues before you finish.',
  );
} else if (mode === 'post' && frontend) {
  (state.edited ||= {})[root] = Date.now();
  save();
} else if (mode === 'stop' && state.edited && !input.stop_hook_active) {
  const unchecked = Object.entries(state.edited).filter(([dir, at]) => {
    const report = path.join(dir, '.design-check', 'report.json');
    return fs.existsSync(dir) && (fs.existsSync(report) ? fs.statSync(report).mtimeMs : 0) < at;
  });
  if (unchecked.length)
    process.stdout.write(
      JSON.stringify({
        decision: 'block',
        reason: `Frontend files changed since the last visual check in ${unchecked.map(([dir]) => dir).join(', ')}. There, run \`npm run lint\` and \`npm run design:check\`, read .design-check/report.md, look at the screenshots of the pages you changed (desktop, tablet and phone, at rest and in use), fix what is wrong, and re-run until it is clean (DESIGN.md section 9).`,
      }),
    );
}
