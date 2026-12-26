---
name: frontend-design-check
description: Use before and after creating or changing any frontend page, component, style or layout in a project with a DESIGN.md. It loads the project's design system (grid, spacing, type, radius, breakpoints), keeps changes on its tokens, then renders the real pages at desktop, tablet and phone widths, screenshots them and fixes alignment, whitespace, hierarchy and mobile problems before the work is called done.
---

# Frontend design check

The design rules live in the project's `DESIGN.md`. This skill is the procedure that
applies them. Follow every step. Do not stop at suggestions: fix what the check finds.

## 1. Before you change anything

1. Read `DESIGN.md` in full. Note the design system it names, the token file, the
   grid and page widths, the breakpoints and the touch-target minimum.
2. Read the token file it points to (in Slate, `src/styles/tokens.css`).
3. Find the shared classes the page already uses (panels, stats, tables, rows).
   Reuse them before you write new CSS.

## 2. While you change it

- Use tokens for every spacing, radius, font size and control height. Never
  write a raw `px` value for these, and never invent a token value between
  two steps.
- Keep other dimensions on the grid that `DESIGN.md` defines.
- Use only the breakpoints in `DESIGN.md`. Let components adapt to their own
  width with container queries. Give every size container a definite width.
- Use native `button` and `a` elements for interactive things, one `h1` per page,
  and heading levels that do not skip.
- Do not add a second design system's sizes for one component.

## 3. After the change: verify

Run, from the repository root:

```sh
npm run lint          # ESLint + token lint; must pass
npm run design:check  # build, seed, render, screenshot, audit
```

`design:check` writes `.design-check/report.md`, `report.json` and one PNG per
page per width (1440, 768 and 390 px by default). Options:
`-- --pages home,project:overview`, `-- --widths 1440,390`, `-- --dark`.

Then:

1. **Fix every ERROR.** Horizontal overflow at any width is an error. So is `in use`:
   a control, tooltip or menu that is cut off, covered or missing when it is used.
   If you added a feature, seed it and add its menu or hover state to `STATES` in
   `scripts/design-check.mjs`, or the check passes without looking at it.
2. **Fix every WARN.** These are off-scale spacing, type or radius; page blocks
   that start on different left edges; touch targets under 24 px; and skipped
   heading levels. If a warning is a false positive, fix the audit in
   `scripts/design-check.mjs` and say why. Do not ignore it.
3. **Look at the screenshots** of every page you touched, at all three widths, at
   rest and in use (`-hover-`, `-card-menu-`, `-options-`, `-task-`)
   (use the Read tool on the PNG files). Check:
   - Alignment: blocks share the gutter edge, and rows share center lines.
   - Whitespace: spacing inside a group is smaller than spacing between groups,
     and no column is left half empty beside a full one.
   - Hierarchy: the eye goes title, summary metrics, primary content, context.
     There is one primary action.
   - Mobile: nothing is clipped, nothing scrolls sideways, and headers and
     controls wrap flush left. Dates and numbers do not break across lines.
     Targets are big enough.
   - Both themes, when colors or surfaces changed (`--dark`).
4. Fix the problems, then run the check again. Repeat until the report is clean
   and the screenshots pass your review.
5. Report what you checked and what you fixed. If the check could not run (no
   browser, build failure), say so plainly. Do not claim visual verification
   you did not do.

## Adapting to another project

Copy `DESIGN.md`, `scripts/design-check.mjs` and `scripts/lint-tokens.mjs`. Then
change the seed data, page routes and readiness selector in `design-check.mjs`
to match that app, and point the token lint at its style folder. The audit reads
the token scales from the page's `:root` custom properties (`--space-*`, `--fs*`,
`--r*`), so it follows whatever scale that project defines.
