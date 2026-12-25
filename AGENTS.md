# Agent instructions for Slate

## Frontend changes

Every time you create or change a frontend page, component or style (`src/**/*.js`,
`src/**/*.css`, `index.html`):

1. Read [DESIGN.md](DESIGN.md) first. Slate follows the Atlassian Design System.
   Use only the tokens in `src/styles/tokens.css` for spacing, radius, font size
   and control heights.
2. After the change, run `npm run lint` and `npm run design:check`.
3. Read `.design-check/report.md` and look at the screenshots of the pages you
   changed at 1440, 768 and 390 px. Check alignment, whitespace, visual hierarchy
   and mobile layout.
4. Fix every error, warning and visual problem you find, and repeat until clean.

The full procedure is in
[.claude/skills/frontend-design-check/SKILL.md](.claude/skills/frontend-design-check/SKILL.md).
Claude Code enforces it with hooks in `.claude/settings.json`.
