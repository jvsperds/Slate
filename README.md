# Slate

A calm, structured project management workspace: home dashboard, inbox, my tasks, projects with
board / list / table / calendar / timeline / files views, members, teams, activity and settings.

The app is plain JavaScript ES modules and CSS, bundled by [Vite](https://vite.dev). The server is
Node.js with its built-in SQLite database. Neither has a runtime dependency.

![Slate home dashboard](docs/preview.png)

## Run it

Requires Node.js 22.13 or newer (`.nvmrc` pins 22).

```bash
npm ci
npm run build
npm start         # http://localhost:3000
```

The first start prints a one-time setup link. Open it to create the owner account.

To run it in a container instead, see [Docker Compose](#docker-compose).

| Variable      | Default     | Meaning                                                                                                  |
| ------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `PORT`        | `3000`      | Port to listen on                                                                                        |
| `HOST`        | `127.0.0.1` | Address to listen on. Use `0.0.0.0` to accept other machines                                             |
| `DATA_DIR`    | `data`      | Folder that holds the database, uploads included                                                         |
| `APP_URL`     |             | Public address, such as `https://studio.example.com`. Used in links; `https` also makes cookies `Secure` |
| `TRUST_PROXY` |             | Set to `1` only behind a reverse proxy that sets `X-Forwarded-For` and `X-Forwarded-Proto`               |

Put a reverse proxy with HTTPS in front of the server before you expose it beyond your own machine:
passwords and API keys travel in the requests.

### Docker Compose

Requires Docker with Compose v2. Node.js is not needed. From a clone of this repository:

```bash
docker compose up -d --build
docker compose logs slate      # shows the one-time setup link
```

Open the link to create the owner account. Slate is then at http://localhost:3000 and starts again with Docker.

Data is in the `slate-data` volume and survives rebuilds and `docker compose down`.
**`docker compose down -v` deletes it.**

| To do this                 | Run                                                                         |
| -------------------------- | --------------------------------------------------------------------------- |
| Update                     | Back up, then `git pull` and `docker compose up -d --build`                 |
| Stop, start                | `docker compose stop`, `docker compose start`                               |
| Reset the owner's password | `docker compose exec slate node server/index.js reset-link you@example.com` |

Settings are in `compose.yaml`; run `docker compose up -d` after a change:

- **Another port:** change the first `3000` in `ports`, as in `'127.0.0.1:8080:3000'`, and `APP_URL` to match.
- **Reverse proxy on the same machine:** set `APP_URL` to the public `https` address and add `TRUST_PROXY: '1'`.
- **Other machines:** remove `127.0.0.1:` from `ports`, only behind HTTPS.

Back up while it runs:

```bash
docker compose exec slate node -e "new (require('node:sqlite').DatabaseSync)('/data/slate.db').exec('VACUUM INTO \'/data/backup.db\'')"
docker compose cp slate:/data/backup.db backup.db
docker compose exec slate rm /data/backup.db
```

Restore `backup.db`, replacing the current data:

```bash
docker compose stop
docker compose cp backup.db slate:/data/slate.db
docker compose run --rm -u root slate sh -c "rm -f /data/slate.db-wal /data/slate.db-shm && chown node:node /data/slate.db"
docker compose start
```

### Back up and restore

Everything is in `DATA_DIR/slate.db`. The server copies it to `DATA_DIR/backups/slate-YYYY-MM-DD.db` when it starts and
then once a day (UTC), and keeps the newest seven. Each copy is as large as the database, uploads included. They are on
the same disk, so copy them to another machine as well.

This makes an extra copy at any time while the server runs:

```bash
node -e "new (require('node:sqlite').DatabaseSync)('data/slate.db').exec(\"VACUUM INTO 'backup.db'\")"
```

To restore, stop the server, delete `slate.db-wal` and `slate.db-shm`, and put the copy back as `slate.db`.

### Accounts

- There is no open sign-up. Owners and admins create a personal link for each person
  (Members → Invite member). The server sends no email, so you pass the link on.
- Forgotten password: an admin creates a reset link from the member's menu. If the owner is locked
  out, run `node server/index.js reset-link you@example.com` on the server.
- Each person can turn on two-factor sign-in (Settings → Two-factor sign-in) with any authenticator app, and gets eight
  recovery codes. A password reset link does not skip the code. If someone loses both phone and recovery codes, an admin turns
  it off from the member's menu; for the owner, run `node server/index.js reset-2fa you@example.com` on the server.
- Admins see the latest sign-in attempts in Settings → Sign-in log. Behind a reverse proxy, set `TRUST_PROXY=1`, or every
  entry shows the proxy's address. Attempts refused by the rate limit are not listed. Entries are deleted after 90 days.
- Passwords are hashed with scrypt. Session tokens, API keys, links and recovery codes are stored only as hashes. The
  two-factor setup key has to be stored as it is, so keep the database and its backups private.

### Board columns

Each project starts with five columns, one per status. Change them from the project's menu → Board columns: rename, reorder,
add and delete. Every column belongs to a status, so several columns can share one (Testing and QA are both In Progress).
Filters and reports across projects, the API's `status` and GitHub keep using the status. Tasks in a deleted column move to
another one with the same status, or to the nearest open one.

### Custom fields

For data the standard fields don't cover, open the project's menu → Custom fields. A field is text, a number, a date, pick one,
pick several, a checkbox, a person or a link. Set the values in a task or in the project's table. A project's views can filter
and sort by them, and its CSV export and the API include them. The type of a field stays as it is once saved.

Deleting a field hides its values. Undo brings them back, and so does moving a task back after it was moved to a project
without that field. A duplicated project has the same fields, so values move along between the two.

### Relations, milestones and pages

- **Relations:** a task can be related to, duplicate or be part of another one, in any project. Both tasks show it, and a task
  also shows what it blocks. People who can't open the other task don't see the relation.
- **Milestones:** add them on the project's overview. With a start date a milestone works as a sprint. Once a project has one,
  its tasks can be put in it, and its views can filter, group and sort by it. The overview shows how much is done. A task that
  moves to another project, or the next one of a repeating task, starts without a milestone.
- **Pages:** the project's Pages tab holds notes, specs and decisions. Anyone who can open the project can read them; editing
  needs “Can edit”. There is no version history: when two people type in the same page, the last one to save wins.

### Time report

Time in the sidebar adds up what was logged in a period, by person, project, task or day, and exports it as CSV.

### Notifications and calendar

- **Follow a task** with the bell to hear about its comments and status changes.
- **Reminders** arrive from 8:00 in your own time zone, which the app takes from your browser: the day before a task
  assigned to you is due, and once when it is overdue.
- **Webhook:** Settings → Notifications can also send your notifications to Slack, Discord, Mattermost or your own
  endpoint. The JSON has `text`, `content` (the same text, for Discord) and `items`. Each message is tried once. Only the
  owner can use an address on a private network. Set `APP_URL` to get links in the messages.
- **Calendar feed:** Settings → Calendar feed makes a private address that calendar apps can subscribe to. It shows your
  open tasks that have a due date.

### GitHub pull requests

An admin connects GitHub in Settings → GitHub, which gives the address and secret for a webhook. A pull request then shows
on every task named in its title or branch (`WEB-12`), or closed in its description (`Closes WEB-12`). Merging it into the
default branch completes those tasks, with the owner shown as the author.

### Import from Kaneo

The owner can do this in Settings → Import: paste the address and an API key, check the preview, then import. If the request
is cut off by a reverse proxy's time limit, the import still finishes. Run it again to check: it adds only what is missing.

To do it from a terminal, create an API key in Kaneo, start Slate once so the owner account exists, then on the server:

```bash
export KANEO_URL=https://kaneo.example.com KANEO_API_KEY=…
node server/import-kaneo.js            # dry run: lists what would be created and what has no match
node server/import-kaneo.js --apply    # import
```

With Docker Compose, run it in the container:

```bash
docker compose exec -e KANEO_URL=https://kaneo.example.com -e KANEO_API_KEY=… slate node server/import-kaneo.js
```

It only reads from Kaneo, and Slate can keep running. Running it again adds what is new and skips what is already
here, so edits made in Slate stay. Task numbers, dates, priorities, labels and comments are kept.

| Option             | Meaning                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| `--workspace NAME` | One Kaneo workspace instead of all the key can open                                               |
| `--map "NAME=ID"`  | Send a Kaneo column to `backlog`, `todo`, `progress`, `review` or `done`. Repeatable              |
| `--tz ZONE`        | Time zone for turning Kaneo's times into dates, such as `America/New_York`. Default: the server's |

- Invite people first. Tasks are assigned by matching email addresses.
- Each project starts private to you and the people of its Kaneo workspace. Change that under Share.
- Files, images, custom fields, time entries and “related” links are not imported. Descriptions keep their Markdown.

## REST API

Create a key in Settings → API keys & MCP and send it as `Authorization: Bearer slate_…`. A key can do
what its owner can do with projects and tasks; it cannot manage accounts or keys. When you create a key you can make it read
only and give it an expiry date. Keys never ask for a two-factor code. Tasks and projects
are addressed by id or key (`WEB-12`, `WEB`). Errors are `{ "error": "…" }`.

| Method and path              | MCP tool         | What it does                                                               |
| ---------------------------- | ---------------- | -------------------------------------------------------------------------- |
| `GET /me`                    | `whoami`         | The account this key belongs to, and the workspace.                        |
| `GET /members`               | `list_members`   | People in the workspace.                                                   |
| `GET /labels`                | `list_labels`    | Labels in the workspace.                                                   |
| `POST /labels`               | `create_label`   | Create a label.                                                            |
| `PATCH /labels/:label`       | `update_label`   | Rename or recolour a label. Admins only.                                   |
| `DELETE /labels/:label`      | `delete_label`   | Delete a label and take it off every task. Admins only.                    |
| `GET /projects`              | `list_projects`  | Projects you can open.                                                     |
| `GET /projects/:project`     | `get_project`    | One project.                                                               |
| `POST /projects`             | `create_project` | Create a project. You become its lead.                                     |
| `PATCH /projects/:project`   | `update_project` | Change a project. Only the fields you send change.                         |
| `DELETE /projects/:project`  | `delete_project` | Delete a project with all its tasks, files and comments. Prefer archiving. |
| `GET /tasks`                 | `list_tasks`     | Find tasks. Filters combine. Sorted by last update, newest first.          |
| `GET /tasks/:task`           | `get_task`       | One task with its description, subtasks, attachments, comments and time.   |
| `POST /tasks`                | `create_task`    | Create a task.                                                             |
| `PATCH /tasks/:task`         | `update_task`    | Change a task. Only the fields you send change; project moves it.          |
| `DELETE /tasks/:task`        | `delete_task`    | Delete a task and its comments. Prefer archiving.                          |
| `POST /tasks/:task/comments` | `add_comment`    | Comment on a task. Write @Full Name to notify someone.                     |
| `PATCH /comments/:comment`   | `update_comment` | Change the text of a comment you wrote.                                    |
| `DELETE /comments/:comment`  | `delete_comment` | Delete a comment.                                                          |
| `POST /tasks/:task/time`     | `log_time`       | Log time you spent on a task.                                              |
| `DELETE /time/:entry`        | `delete_time`    | Delete a time entry.                                                       |
| `GET /time`                  | `list_time`      | Time entries by day, project or person, with the total.                    |
| `GET /pages`                 | `list_pages`     | Pages of a project, without their text.                                    |
| `GET /pages/:page`           | `get_page`       | One page with its text.                                                    |
| `POST /pages`                | `create_page`    | Create a page in a project.                                                |
| `PATCH /pages/:page`         | `update_page`    | Change a page.                                                             |
| `DELETE /pages/:page`        | `delete_page`    | Delete a page.                                                             |
| `GET /activity`              | `list_activity`  | Recent changes, newest first.                                              |

Paths start with `/api/v1`. `GET` options go in the query string, everything else in a JSON body. The MCP tool list
describes every field and its allowed values.

```bash
curl -H "Authorization: Bearer $SLATE_KEY" -H "Content-Type: application/json" \
  -d '{"project":"WEB","title":"Write release notes","assignee":"me","due":"2026-12-01"}' \
  http://localhost:3000/api/v1/tasks
```

## MCP

The same operations are MCP tools at `/mcp` (Streamable HTTP). Any MCP client works, with any model. Settings → API keys &
MCP has the exact steps for each app.

| App                               | Connects with    | Slate can be on localhost |
| --------------------------------- | ---------------- | ------------------------- |
| Claude Code, Gemini CLI           | API key or OAuth | Yes                       |
| Codex                             | OAuth or API key | Yes                       |
| LM Studio, Open WebUI with Ollama | API key          | Yes                       |
| claude.ai, ChatGPT, Gemini app    | OAuth            | No: needs public HTTPS    |

With OAuth the app needs only the address. It sends you to Slate to sign in and allow it, and then appears in Settings →
API keys & MCP, where you can revoke it. For the apps on the web, set `APP_URL` to the public `https` address first.

## Develop

```bash
npm run dev       # http://localhost:5173 with hot reload; the API runs in the same process
npm test          # server and sync tests
npm run lint      # ESLint
npm run format    # Prettier
```

## Project structure

```
index.html              HTML entry; loads src/main.js
public/favicon.svg      brand mark
vite.config.js          Vite config, including the Lucide icon-subset plugin
eslint.config.js        lint rules (ESLint flat config); formatting by Prettier (.prettierrc.json)
docs/preview.png        README screenshot
server/
  index.js              production entry: settings, start, reset-link command
  changes.js            the rows that changed for a person since a version
  oauth.js              sign-in for MCP clients
  github.js             reads pull request webhooks
  calendar.js           due dates as an iCalendar feed
  webhook.js            posts notifications to a member's webhook
  import-kaneo.js       copies projects, tasks, labels and comments from Kaneo
  app.js                HTTP: routes, sessions, limits, security headers, static files
  domain.js             validation, permissions and every write; what each person may see
  api.js                one operation table for both the REST API and the MCP tools
  auth.js  db.js        password hashing, tokens, rate limits; schema and migrations
src/
  main.js               entry: imports styles and modules, then boots the app
  styles/
    index.css           imports every stylesheet in cascade order
    tokens.css          colours, spacing, type, radius, the shared --gutter
    base.css  components.css  shell.css  panels.css  overlays.css  states.css  motion.css  responsive.css
    views/              list, board, table, calendar, timeline, projects & files
    pages/              settings, auth & onboarding
  core/                 utilities, constants, icons, store (state + lookups), theme,
                        sync (load, save, poll) and diff (change sets)
  ui/                   shared render helpers, toasts, the select dropdown
  shell/                render loop and router, sidebar/topbar layout, skeletons, view engine
  components/           task list renderer
  pages/                one module per route
  views/                project views: board, table, calendar, timeline, files, overview
  overlays/             task drawer, modals, popovers, context menu, command palette
  features/             teams, labels, columns, custom fields, subtasks, archive (rendering)
  actions/              user actions, event wiring, keyboard shortcuts, drag and drop
```

### Layers

Dependencies point downward:

1. `core/` depends on nothing else in the app.
2. `ui/`, `shell/`, `components/`, `pages/`, `views/`, `overlays/` and `features/` render HTML from state.
3. `actions/` change state and re-render. Each action module registers its handlers on the
   shared action table (`A`) when it loads, so `main.js` imports them after `actions/actions.js`.

### How data moves

Actions change the workspace in memory and call `save()`. `core/sync.js` compares it with the copy the
server last confirmed and sends only the changed fields, so two people can edit different fields of
one task. The last write wins when they edit the same field. The app checks for other people's changes
every five seconds and gets only the rows that differ. The server validates every write and decides who may make it; the app never does.

## Conventions

- **Rendering:** each page or view is a function that returns an HTML string from the store
  (`S`). `render()` rebuilds the shell and keeps focus and scroll positions.
- **Interactions:** elements declare `data-a="actionName"`. `actions/events.js` delegates the
  click to `A.actionName`. Inputs use `data-in`, blur handlers use `data-blur`.
- **Layout:** every page edge uses `var(--gutter)`, so the breadcrumb, page header, toolbar,
  list, table and board start on the same line.
- **Dropdowns:** write a normal `<select class="select">`. `ui/select.js` renders it as the
  design-system menu and keeps the native element as the source of truth.
- **Icons:** call `ic('name')` with any [Lucide](https://lucide.dev) icon name. The
  `virtual:icons` plugin bundles only the icons the source uses.

## License

[MIT](LICENSE). Slate is based on [Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio), © 2026 Gr8r Studio.
