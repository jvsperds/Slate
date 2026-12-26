# Slate design guidelines

Read this file before you create or change any frontend page. Use only the tokens in
[`src/styles/tokens.css`](src/styles/tokens.css). After a change, run the visual check
in [section 9](#9-visual-check).

## 1. Design system: Atlassian

Slate uses the **Atlassian Design System** as its only source of layout, spacing,
type, radius and breakpoint rules. Do not mix rules from other systems: two scales
on one screen produce near-miss sizes (14 px next to 16 px, 6 px next to 8 px) that
read as errors.

### Why Atlassian

| System        | Base and scale                                            | Grid and breakpoints                                                                                | Fit for Slate                                                                                                                                                                   |
| ------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Atlassian** | 8 px base; 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80 | 12 columns; 320 / 480 / 768 / 1024 / 1440 / 1768; margins 16 → 32                                   | **Chosen.** Same product category (issue tracking, boards, timelines, dense lists). Ships its tokens as CSS custom properties, as Slate does. Fine 2/4/6 steps suit dense rows. |
| Ant Design    | 8 px base; 24 columns                                     | xs <576, sm 576, md 768, lg 992, xl 1200, xxl 1600                                                  | Good for admin back-ends. Its grid is a React component, and Slate is plain JS and CSS.                                                                                         |
| IBM Carbon    | 2–160 px; 8 px mini unit                                  | 16 columns; 320 / 672 / 1056 / 1312 / 1584                                                          | Dense enterprise UI, but tied to IBM Plex and a 16-column grid that Slate does not use.                                                                                         |
| Fluent 2      | 4 px base; ramp also has 10, 28, 36, 52, 56               | 320 / 480 / 640 / 1024 / 1366 / 1920                                                                | The extra steps invite the off-scale values Slate is removing. No numeric gutters or margins.                                                                                   |
| Material 3    | 4 dp base                                                 | Window classes: compact <600, medium 600–839, expanded 840–1199, large 1200–1599, extra-large ≥1600 | Built for Android and adaptive panes, not dense desktop tables.                                                                                                                 |
| Apple HIG     | Platform points; size classes (compact, regular)          | No web breakpoints                                                                                  | Native platforms. Slate adopts its principles (sections 5–7), not its sizes.                                                                                                    |

Slate keeps these principles from the other systems, because they do not conflict
with Atlassian's numbers:

- Apple HIG: order content by importance, align to scan, indent to subordinate,
  group with space before lines, use progressive disclosure, and lay out by
  available space rather than device type.
- Fluent 2 and Carbon: more space around an element makes it more important.
  Group with space instead of lines where you can.
- Ant Design: use 3 to 5 type sizes on one screen. Use tabular figures for
  numbers in columns.
- Apple HIG and Fluent 2: aim for 44 × 44 px touch targets. 24 × 24 px is the floor.

## 2. Grid and page layout

| Rule                                                                 | Value                                            | Token                      |
| -------------------------------------------------------------------- | ------------------------------------------------ | -------------------------- |
| Page width, wide pages (default)                                     | 1296 px, margins included (Atlassian fixed-wide) | `--page-w`                 |
| Page width, reading pages (activity, search, notifications, archive) | 864 px (Atlassian fixed-narrow)                  | `--page-narrow`            |
| Page margin (gutter) at 1024 px and above                            | 32 px                                            | `--gutter` = `--space-400` |
| Page margin below 1024 px                                            | 16 px                                            | `--gutter` = `--space-200` |
| Gutter between columns and stacked panels                            | 16 px                                            | `--space-200`              |
| Columns                                                              | 12. A two-column dashboard spans 7 + 5.          | `.grid2`                   |

- Top-level blocks of a page (header, stats, grid, panels) start on **one left
  edge**: the gutter. The visual check fails a page whose blocks start at
  different x positions.
- Buttons, icons and inline controls use spacing tokens, not grid columns.
  Overlays (modals, popovers, menus) sit outside the grid.

## 3. Tokens

Raw `px` values for spacing, radius, font size or control height are not allowed.
`npm run lint` fails on them (`scripts/lint-tokens.mjs`). Allowed exceptions are
`0`, `1px` hairlines, layout offsets above 80 px, sizes computed from a token
(`calc(var(--h-xs) - 4px)`), and lines marked `token-exempt: <reason>`.

### Spacing (Atlassian `space.*`)

| Token                          | px    | Use                                           |
| ------------------------------ | ----- | --------------------------------------------- |
| `--space-025`                  | 2     | Hairline gaps, segmented-control inset        |
| `--space-050`                  | 4     | Icon to text, badge padding, list cell gaps   |
| `--space-075`                  | 6     | Tight icon groups, label padding              |
| `--space-100`                  | 8     | Default gap inside a control or row           |
| `--space-150`                  | 12    | Card padding, gap between related controls    |
| `--space-200`                  | 16    | Panel padding, gap between panels and columns |
| `--space-250`                  | 20    | Section spacing inside a panel                |
| `--space-300`                  | 24    | Header to content                             |
| `--space-400`                  | 32    | Page margin (desktop), page top spacing       |
| `--space-500` – `--space-1000` | 40–80 | Page-level separation, empty states           |

Small (0–8) is for inside a component, medium (12–24) for between components,
large (32–80) for page structure.

### Type (Atlassian `font.*`)

| Token      | px / line height | Role                                         |
| ---------- | ---------------- | -------------------------------------------- |
| `--fs-xs`  | 12 / 16          | Metadata, labels, table headers, counts      |
| `--fs`     | 14 / 20          | **Default UI text**, panel titles, rows      |
| `--fs-md`  | 16 / 24          | Modal and dialog titles, search input        |
| `--fs-lg`  | 20 / 24          | Project title, full-page state headings      |
| `--fs-xl`  | 24 / 28          | Page titles (`h1`), metric values (`.stats`) |
| `--fs-2xl` | 28 / 32          | Reserved for display text; unused today      |

Use weight 400 for body text, 500 for emphasis inside a row, and 600 for headings.
Make hierarchy with size and space before you add weight or color. Each page has
one `h1`, and heading levels do not skip.

### Radius (Atlassian `radius.*`)

| Token      | px  | Use                                               |
| ---------- | --- | ------------------------------------------------- |
| `--r-xs`   | 2   | Checkboxes, badges, keyboard keys                 |
| `--r-sm`   | 4   | Tags, tooltips, compact buttons, touch checkboxes |
| `--r`      | 6   | Buttons, inputs, selects, nav items               |
| `--r-lg`   | 8   | Cards, panels, popovers, menus                    |
| `--r-xl`   | 12  | Modals, board columns, large containers           |
| `--r-full` | 999 | Avatars, pills, switches                          |

### Component sizes

| Token        | px  | Use                                                         |
| ------------ | --- | ----------------------------------------------------------- |
| `--h-xs`     | 20  | Chips, inline counters, switch track                        |
| `--h-sm`     | 24  | Compact and icon buttons, segmented controls, touch minimum |
| `--h-md`     | 32  | Buttons, inputs, selects (Atlassian default button)         |
| `--h-lg`     | 40  | Large inputs, auth fields, list rows (`--row-h`)            |
| `--topbar-h` | 48  | Top bar                                                     |
| `--side-w`   | 256 | Sidebar                                                     |

Other widths and heights stay on the 4 px grid (2 px below 16 px).

## 4. Component alignment

- Text aligns left. Center only icons, avatars and single focal elements
  (empty states).
- In a row, the icon, text and trailing controls share one center line
  (`align-items: center`). A row's height comes from a token, not from padding.
- Numbers in columns use `.num` (tabular figures) and align right or center.
  Dates and numbers never wrap.
- A panel's title and its actions sit on one line. When a narrow panel must wrap
  them, the wrapped row starts flush with the title, not indented.
- Inside a panel, content starts at the panel padding (`--space-200`). Rows that
  span the panel keep that inset for their content.

## 5. Visual hierarchy

1. Page title (`--fs-xl`, 600) and the primary action, top left and top right.
2. Summary metrics (`.stats`): the most important numbers, once per page.
3. Primary content (left 7 columns): what the user acts on.
4. Context (right 5 columns): details, phases, activity.

Use one primary button per view. Show secondary actions as `btn-secondary` or
ghost buttons, and put rare actions in a menu. A view's toolbar holds search, filter, sort and one
**Options** menu (`optionsBtn`); everything else about the view goes in that menu, and
its button counts what is switched on. A card shows only what has a value. Use red and amber only for state
(overdue, at risk), never for decoration.

## 6. Whitespace

- Group by proximity: related items 4–8 px apart, separate groups 12–16 px apart,
  sections 24–32 px apart. Space between groups is always larger than space
  inside them.
- Prefer space over borders to separate groups. Use one border style
  (`--border` for containers, `--divider` for rows).
- Dense where people scan (lists, tables, boards: 40 px rows, 8–12 px gaps).
  Calm where people read (descriptions: max 70 characters a line,
  `text-wrap: pretty`).
- Do not leave a column visibly shorter than its neighbor when you can move a
  panel to balance them.

## 7. Responsive rules

| Width       | Atlassian breakpoint | Slate behavior                                                    |
| ----------- | -------------------- | ----------------------------------------------------------------- |
| < 768 px    | xxs / xs             | Phone: bottom tab bar, 16 px margins, stacked layout, touch sizes |
| 768–1023 px | s                    | Tablet: sidebar becomes a drawer, 16 px margins                   |
| ≥ 1024 px   | m and up             | Desktop: fixed sidebar, 32 px margins                             |

- Media queries use only `max-width: 767px` and `max-width: 1023px`. The script
  check `innerWidth < 1024` in `src/shell/render.js` must match.
- Components adapt to **their own width** with container queries, not to the
  viewport (Apple HIG size classes; Chrome modern-web-guidance). Current
  thresholds: dashboard grid at 864 px (Atlassian fixed-narrow), stats at 624 px,
  data tables stack into labelled rows below 560 px.
- An element that is a size container must have a definite width
  (`width: 100%`). Otherwise it can collapse inside a flex parent.
- Touch screens (`hover: none`): every target is at least 24 × 24 px. Checkboxes,
  switches, segmented controls and phase rows grow on touch.
- Nothing scrolls the page sideways. A wide table scrolls inside a labelled,
  focusable region.

## 8. Accessibility minimums

- Contrast meets WCAG AA in light and dark themes.
- Interactive elements are native `button` or `a` elements. No clickable `div`.
- Progress bars and charts have a text name (`aria-label`) that says what they
  measure.
- Motion respects `prefers-reduced-motion`.

## 9. Visual check

Run this after every frontend change, before you finish.

1. Run `npm run lint`. It runs ESLint and the token lint.
2. Run `npm run design:check`. It builds the app, seeds a demo workspace, renders
   every main page in headless Edge or Chrome at 1440, 768 and 390 px, and saves
   screenshots and `report.md` in `.design-check/`. It then **uses** the pages: it
   hovers controls and opens menus (every page at 1440 px, Board and Timeline at all
   widths), and saves screenshots of the hover, menu and task states. Add `--dark` for the dark
   theme, and `--pages home,project:overview` to limit the pages.
3. Fix every **error**: horizontal overflow, and anything cut off, covered or missing
   when a control is hovered or a menu is opened (`in use`). A new feature needs seed
   data in `scripts/design-check.mjs`, and a new menu or hover state an entry in
   `STATES`; the check can't see what it doesn't render.
4. Fix every **warning**: off-scale spacing, type or radius; misaligned page
   blocks; touch targets under 24 px; skipped headings.
5. Open the screenshots of the pages you changed at all three widths, and check:
   - **Alignment:** edges line up with the gutter and with each other.
   - **Whitespace:** gaps follow section 6, and no column is left half empty.
   - **Hierarchy:** the eye goes title, metrics, primary content, context.
   - **Mobile:** nothing is clipped or cramped, and nothing wraps awkwardly.
6. Fix what you find, and repeat until the report is clean and the screenshots
   pass.

The check needs Edge or Chrome. Set `CHROME_PATH` if the browser is in another
location. Claude Code sessions in this repository enforce these steps with hooks
(`.claude/settings.json`). The skill `.claude/skills/frontend-design-check`
describes the full procedure.
