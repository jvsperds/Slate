# Slate

A calm, structured project management workspace: home dashboard, inbox, my tasks, projects with
board / list / table / calendar / timeline / files views, members, teams, activity and settings.

The app is plain JavaScript ES modules and CSS, bundled by [Vite](https://vite.dev). The server is
Node.js with its built-in SQLite database. Neither has a runtime dependency.

![Slate home dashboard](preview.png)

## About this fork

Slate is my personal fork of [Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio),
adapted to suit my own workflow, self-hosting setup, and layout preferences. The original
project gave me the foundation; this fork is where I make it work the way I want to use it.

I share it in case those choices are useful to someone else. Features and priorities follow
my own needs, so this fork may take a different direction from upstream.

**Maintenance expectations:** I do not have the capacity to maintain this as a supported
project. Fixes, updates, issue responses, and pull request reviews are not guaranteed.
The changes in this fork are heavily AI-generated — “AI slop maxed,” if you will.
Expect rough edges and check that it works for your needs before relying on it.

Slate is maintained independently and is not an official Gr8r Studio release. Credit for
the original work belongs to its authors. Their copyright notice and the [MIT license](../LICENSE)
are preserved; changes here do not imply their endorsement.

## Walk through the workspace

1. **Start at Home.** Use the left sidebar to move between personal work and workspace pages.
   Collapse it for more room. On small screens, use the navigation menu and bottom navigation.
2. **Plan your day.** Open My tasks for assigned work, Inbox for task notifications, and Favorites
   for saved items. Search finds work across projects you can access.
3. **Open Projects.** Choose a project, then switch its view without leaving the project.

| Project view | Use it for                                                               |
| ------------ | ------------------------------------------------------------------------ |
| Overview     | Project context and progress                                             |
| Board        | Move tasks between workflow columns                                      |
| List         | Scan tasks in compact rows                                               |
| Table        | Compare task properties in columns                                       |
| Calendar     | Plan work by date                                                        |
| Timeline     | See work across a date range, schedule it and compare it with a baseline |
| Files        | Keep project files in folders, and read images, PDF and Word files       |

4. **Open a task.** The task panel brings its description, properties, subtasks, attachments,
   comments, and time entries together. Use the follow control to receive updates.
5. **Coordinate the workspace.** Use Members and Teams for people, Activity for recent changes,
   and the workspace Calendar and Timeline for planning across projects.
6. **Configure integrations.** Settings contains account options, notifications, calendar feeds,
   API keys and MCP. Administrative options depend on your role.

This guide describes `1.8.0`. Older images lack some of these features, such as email and the one-page timeline.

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
| `DATA_DIR`    | `data`      | Folder that holds the database, the uploads and the daily backups                                        |
| `APP_URL`     |             | Public address, such as `https://studio.example.com`. Used in links; `https` also makes cookies `Secure` |
| `TRUST_PROXY` |             | Set to `1` only behind a reverse proxy that sets `X-Forwarded-For` and `X-Forwarded-Proto`               |
| `SMTP_URL`    |             | Mail server to send email through; see [Email](#email)                                                   |
| `SMTP_FROM`   |             | Address the messages come from, such as `Slate <slate@example.com>`                                      |

Put a reverse proxy with HTTPS in front of the server before you expose it beyond your own machine:
passwords and API keys travel in the requests.

### Email

Slate can email invites, password resets and notifications through any SMTP server, such as the one of your mail provider.
Without it, everything works as before and you pass links on by hand. Set all three:

```dotenv
APP_URL=https://slate.example.com
SMTP_URL=smtp://USER:PASSWORD@smtp.example.com:587
SMTP_FROM=Slate <slate@example.com>
```

- Use `smtp://` with port 587 (STARTTLS) or `smtps://` with port 465. With a user name, Slate refuses to sign in over an
  unencrypted connection. A relay on your own network can go without a user name: `smtp://relay:25`.
- URL-encode special characters in the user name and password: `@` is `%40`, `/` is `%2F`, `#` is `%23`, `%` is `%25`.
- Many providers need an app password, and only accept a `SMTP_FROM` address that belongs to the account.
- The password stays in the environment. It is not stored in the database or its backups. Keep it out of Git.
- With Compose, put `SMTP_URL` and `SMTP_FROM` in `.env` next to `compose.yaml`, set `APP_URL` in `compose.yaml`, and run
  `docker compose up -d`. Put a value with a `$` in single quotes.
- Then use Settings → Notifications → **Send me a test message** (admins). The last error shows there too, and in the log.
- **People start to get email** once this is on: mentions, assignments and due dates, unless they turn them off.

### Docker Compose

Requires Docker with Compose v2. The checked-in `compose.yaml` builds from source:

```bash
docker compose up -d --build
docker compose logs slate
```

Open the one-time setup link from the logs to create the owner account.
The default address is http://localhost:3000.

#### Compose YAML conventions

- Use `compose.yaml`, two spaces for indentation, and no tabs. Compose v2 does not need a top-level `version`.
- `slate` is the service name. Use it in `logs`, `exec`, `stop`, and `start` commands.
- Quote port mappings and string environment values, especially `'1'` for `TRUST_PROXY`.
- A mapping such as `'127.0.0.1:8080:3000'` means host address, host port, then container port.
  Keep the container port at `3000` unless you also change `PORT` inside the container.
- The image sets `HOST=0.0.0.0` and `DATA_DIR=/data`. Keep these defaults in containers.
  The host binding in `ports` controls access from outside Docker.
- `slate-data:/data` stores the database and uploads in a named volume. Keep it across updates.
  `docker compose down` preserves it; **`docker compose down -v` deletes it**.

#### Environment configuration

The supplied file sets `APP_URL` directly. To configure it through a local `.env`, change its
`ports` and `environment` entries to:

```yaml
ports:
  - '${SLATE_BIND:-127.0.0.1}:${SLATE_PORT:-3000}:3000'
environment:
  APP_URL: '${APP_URL:-http://localhost:3000}'
  TRUST_PROXY: '${TRUST_PROXY:-0}'
```

Create `.env` beside `compose.yaml`:

```dotenv
SLATE_BIND=127.0.0.1
SLATE_PORT=8080
APP_URL=http://localhost:8080
TRUST_PROXY=0
```

Compose uses `.env` for YAML substitution. It does not pass every variable into the container:
only the values referenced by `environment` (or an explicit `env_file`) go there.
Shell variables override `.env` values. `.env` files are ignored by Git; keep credentials out of YAML.
For a direct Node.js launch, set the process environment yourself; the server does not load `.env`.

For HTTPS behind a trusted reverse proxy, set `APP_URL=https://slate.example.com` and `TRUST_PROXY=1`.
The proxy must set `X-Forwarded-For` and `X-Forwarded-Proto`. A proxy in another container cannot reach
this service through its own localhost: put both services on a shared Docker network and route to
`slate:3000`. Publish a host port only if your deployment needs it.

After changes, run `docker compose config --quiet` to check the file, then `docker compose up -d`.
Avoid sharing full `docker compose config` output if your configuration contains secrets.

#### Use a published image

A package exists at [GitHub Container Registry](https://github.com/users/jvsperds/packages/container/package/slate).
Merges to `main` do not publish an image; see [Publish an image](#publish-an-image).

To use the existing package, replace `build: .` with:

```yaml
image: ghcr.io/jvsperds/slate:1.8.0
```

Keep the remaining service settings and volume. If the package is public, skip the login. If it is private, authenticate with a GitHub account that has package access;
use a classic personal access token with `read:packages`, supplied through standard input:

```bash
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin
docker compose pull
docker compose up -d
```

Pin a version for predictable updates. `latest` can change, and the existing image is not evidence that
unmerged features are available. Package visibility and repository association are managed in GitHub's package settings.

| Operation                  | Command                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------- |
| Update a source build      | Back up, then `git pull` and `docker compose up -d --build`                            |
| Update an image            | Back up, select the desired tag, then `docker compose pull` and `docker compose up -d` |
| Stop or start              | `docker compose stop` or `docker compose start`                                        |
| Reset the owner's password | `docker compose exec slate node server/index.js reset-link you@example.com`            |

Back up while it runs:

```bash
docker compose exec slate node -e "new (require('node:sqlite').DatabaseSync)('/data/slate.db').exec('VACUUM INTO \'/data/backup.db\'')"
docker compose cp slate:/data/backup.db backup.db
docker compose exec slate rm /data/backup.db
docker compose cp slate:/data/files files
```

Restore `backup.db` and `files`, replacing the current data:

```bash
docker compose stop
docker compose cp backup.db slate:/data/slate.db
docker compose cp files/. slate:/data/files
docker compose run --rm -u root slate sh -c "rm -f /data/slate.db-wal /data/slate.db-shm && chown -R node:node /data/slate.db /data/files"
docker compose start
```

#### Publish an image

1. Merge a version bump to `main` (`package.json`, `package-lock.json` and `serverInfo` in `server/api.js`)
   and wait for CI to pass.
2. Run the **Publish image** workflow on `main`. It pushes the version tag and `latest` for `linux/amd64`,
   and stops if that version already exists.

The package must grant this repository **Write** under **Manage Actions access** in its settings.

### Back up and restore

The database is `DATA_DIR/slate.db`, and uploads are in `DATA_DIR/files`. **A full backup needs both.** Files uploaded
before the file repository was added stay inside the database.

The server copies the database to `DATA_DIR/backups/slate-YYYY-MM-DD.db` when it starts and then once a day (UTC), and
keeps the newest seven. These copies do not contain the uploads. A deleted upload stays in `files` for about nine days, so
each daily copy still finds the files it names. All of this is on the same disk, so copy it to another machine as well.

This makes an extra copy of the database at any time while the server runs. Copy `files` after it, not before:

```bash
node -e "new (require('node:sqlite').DatabaseSync)('data/slate.db').exec(\"VACUUM INTO 'backup.db'\")"
```

To restore, stop the server, delete `slate.db-wal` and `slate.db-shm`, and put the copy back as `slate.db`. Put the
copied `files` folder back too if the current one is lost.

### File storage

- Uploads count towards three limits in Settings → Storage: the whole workspace (5 GB at first), each project (no limit at
  first) and one file (100 MB at first, 2 GB at most). Only admins change them.
- Copies of a file share its space. Deleted files stop counting at once, but use the disk for about nine more days.
- A reverse proxy has its own limit for uploads. In nginx, set `client_max_body_size` at least as high as the file limit.

### Scheduling and baselines

- **Scheduling: Automatic** on a task starts it on the first working day after its last blocker ends and
  keeps its length in working days. It moves again, later or earlier, when a blocker does. Options → Auto-schedule on the timeline
  turns this on for every open task that has a blocker. Picking a start date, or dragging the bar
  or its left edge, turns it off for that task.
- **Holidays** are set by admins in Settings → Holidays. Working days are Monday to Friday without them. Changing the list moves
  the tasks that are scheduled automatically at once.
- **Lag** is the number of working days (0 to 365) a task waits after a blocker ends. Set it in the task, or by right-clicking the
  line on the timeline. In the API it is `lags`, by the key of the blocker: `{"WEB-12": 2}`.
- **Whole plan** on the timeline fits everything from the first to the last date on one page. Rows get lower to fit too; if a long
  plan still needs scrolling, collapse some groups with their arrows, or all of them with the button next to “Task”.
- **Options** on the timeline holds the grouping, undated tasks, critical path, baselines, Auto-schedule and printing.
- **Critical path** highlights the open tasks that can't slip without moving the project's last due date. Point at another bar to
  see how many working days it can slip. Gaps between tasks count as room to slip.
- **Late marks:** an overdue bar has a red end. A red line means that a blocker ends too late for the next task to start, counting its lag.
- **Tasks without a due date** shows open tasks without a due date as empty rows. Click a day in the row to schedule the task there.
- Tasks are in order of their start until you pick a sort.
- **Timeline bars** move when you drag them, and get longer or shorter when you drag the left edge (start) or the right edge (due).
- **Blockers on the timeline:** drag the dot next to a bar to the task it blocks, or click the dot and then that task. A middle
  click on the bar works like the dot. `Esc` cancels. Click a line to remove it. Both tasks must be in the same project.
- **Phases** move when you drag their bar, with the open tasks in them. Automatic tasks with blockers keep following those.
- Zoom, grouping and collapsed groups are remembered per person, for each project.
- **Print** (in Options) puts the whole plan on one landscape page; choose “Save as PDF” in the print window for a file.
  A plan of more than about 90 rows runs on to more pages.
- **Baselines** save the title, status, assignee and dates of every task in a project. Choose one in the timeline's Options to see the
  old dates under the bars and a list of what changed. A project can have 20.

### Estimates and workload

- Write an estimate as `30m`, `4h`, `1.5d` or `1w 2d`. A day is 8 hours and a week 5 days. Other text, from older tasks or the API,
  stays as it is but isn't counted; the task says so.
- A project's overview adds up its estimates and tracked time. A task shows by how much it went over.
- **Planned hours per week** on the workspace overview spreads what is left of each estimate over the working days up to the due
  date. Overdue work counts for today. Red weeks hold more than the working days that are left in them, at 8 hours each.
  Open tasks without a due date or a readable estimate are counted as unplanned.
- **Duplicate** a project to use it as a template: pick the first day of the copy and all its dates move along.

### Accounts

- There is no open sign-up. Owners and admins create a personal link for each person
  (Members → Invite member). It is emailed if [email](#email) is set up; you can also pass it on yourself.
- Forgotten password: with email set up, “Forgot password?” on the sign-in page sends a link that works once, for a day. An
  admin can also create a reset link from the member's menu. If the owner is locked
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

### Relations, phases and pages

- **Relations:** a task can be related to, duplicate or be part of another one, in any project. Both tasks show it, and a task
  also shows what it blocks. People who can't open the other task don't see the relation.
- **Child tasks** are the ones that are “Part of” another task. They count in its progress with its subtasks, and finishing or
  reopening one is logged on it. When the last part is done, the app offers to complete the parent; it never does so by itself.
- **Phases** are the stages of a project, such as Design, Build and Launch. Each has a start and an end, and holds tasks. Add
  them on the project's overview. The list and table then nest tasks under their phase, and the timeline draws each phase as a
  bar with its tasks below it; Group switches to another grouping. Views can filter and sort by phase too. A task that moves to
  another project, or the next one of a repeating task, starts without a phase.
- **Milestones** from version 1.4 become phases and keep their tasks. One without a start shows as a single day until you give it
  one. In the API and the MCP tools, `milestones` and `milestone` are now `phases` and `phase`, and `date` is `end`.
- **Pages:** the project's Pages tab holds notes, specs and decisions. Anyone who can open the project can read them; editing
  needs “Can edit”. There is no version history: when two people type in the same page, the last one to save wins.

### Time report

Time in the sidebar adds up what was logged in a period, by person, project, task or day, and exports it as CSV.

### Notifications and calendar

- **Follow a task** with the bell to hear about its comments and status changes.
- **Reminders** arrive from 8:00 in your own time zone, which the app takes from your browser: the day before a task
  assigned to you is due, and once when it is overdue.
- **Webhook:** Settings → Notifications can also send your notifications to Slack, Discord, Mattermost or your own
  endpoint. The JSON has `text`, `content` (the same text, for Discord) and `items`. A message that fails is tried
  again five times over about 14 hours. Only the
  owner can use an address on a private network. Set `APP_URL` to get links in the messages.
- **Email:** with [email](#email) set up, Settings → Notifications has a second switch per kind. Mentions, assignments and
  due dates are emailed until you change that; comments and status changes are not. A message waits two minutes, so it
  can group what happens together, and leaves out what you have read in Slate by then. Failed messages are tried again
  like webhooks.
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
  mail.js               sends email through SMTP
  deliver.js            queue of notifications for email and webhooks, with retries
  import-kaneo.js       copies projects, tasks, labels and comments from Kaneo
  app.js                HTTP: routes, sessions, limits, security headers, static files
  schedule.js           dates of tasks that follow their blockers
  domain.js             validation, permissions and every write; what each person may see
  api.js                one operation table for both the REST API and the MCP tools
  auth.js  db.js        password hashing, tokens, rate limits; schema and migrations
src/
  main.js               entry: imports styles and modules, then boots the app
  styles/
    index.css           imports every stylesheet in cascade order
    tokens.css          colours, spacing, type, radius, the shared --gutter
    base.css  components.css  shell.css  panels.css  overlays.css  states.css  motion.css  responsive.css  print.css
    views/              list, board, table, calendar, timeline, projects & files
    pages/              settings, auth & onboarding
  core/                 utilities, constants, icons, store (state + lookups), theme,
                        sync (load, save, poll), diff (change sets), workdays and workload
  ui/                   shared render helpers, toasts, the select dropdown
  shell/                render loop and router, sidebar/topbar layout, skeletons, view engine
  components/           task list renderer
  pages/                one module per route
  views/                project views: board, table, calendar, timeline, files, overview
  overlays/             task drawer, modals, popovers, context menu, command palette
  features/             teams, labels, columns, custom fields, subtasks, archive, baselines, DOCX viewer, uploads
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

[MIT](../LICENSE). Slate is based on [Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio), © 2026 Gr8r Studio.
