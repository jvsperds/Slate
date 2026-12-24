/* SQLite storage: schema, row <-> object mapping, transactions. */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/* One entry per release that changes the schema; PRAGMA user_version records how many have run. */
const MIGRATIONS = [
  `
  CREATE TABLE ws (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL, c TEXT NOT NULL, v INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE teams (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL, c TEXT NOT NULL, desc TEXT NOT NULL DEFAULT '', deleted INTEGER);
  CREATE TABLE members (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE, role TEXT NOT NULL, team TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '', c TEXT NOT NULL, status TEXT NOT NULL, tz TEXT NOT NULL DEFAULT '—', seen INTEGER, pw TEXT, settings TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, user TEXT NOT NULL REFERENCES members(id), dev TEXT NOT NULL, ip TEXT NOT NULL,
    created INTEGER NOT NULL, seen INTEGER NOT NULL, expires INTEGER NOT NULL
  );
  CREATE TABLE api_keys (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, user TEXT NOT NULL REFERENCES members(id), name TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER);
  CREATE TABLE tokens (hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES members(id), expires INTEGER NOT NULL);
  CREATE TABLE projects (
    id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, icon TEXT NOT NULL, color TEXT NOT NULL, status TEXT NOT NULL, team TEXT NOT NULL,
    lead TEXT REFERENCES members(id), start TEXT, due TEXT, members TEXT NOT NULL, perms TEXT NOT NULL, access TEXT NOT NULL, desc TEXT NOT NULL,
    milestones TEXT NOT NULL, archived INTEGER NOT NULL, archivedAt INTEGER, seq INTEGER NOT NULL DEFAULT 0, deleted INTEGER
  );
  CREATE TABLE tasks (
    id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, project TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, status TEXT NOT NULL,
    assignee TEXT REFERENCES members(id), priority TEXT NOT NULL, start TEXT, due TEXT, labels TEXT NOT NULL, subtasks TEXT NOT NULL, deps TEXT NOT NULL,
    desc TEXT NOT NULL, estimate TEXT, recur TEXT, "order" REAL NOT NULL, archived INTEGER NOT NULL, archivedAt INTEGER,
    createdBy TEXT REFERENCES members(id), created INTEGER NOT NULL, updated INTEGER NOT NULL, completedAt INTEGER, prevStatus TEXT, deleted INTEGER
  );
  CREATE INDEX tasks_project ON tasks(project);
  CREATE TABLE comments (
    id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), by TEXT NOT NULL REFERENCES members(id), at INTEGER NOT NULL,
    text TEXT NOT NULL, re TEXT NOT NULL, deleted INTEGER
  );
  CREATE INDEX comments_task ON comments(task);
  CREATE TABLE blobs (id TEXT PRIMARY KEY, data BLOB NOT NULL);
  CREATE TABLE files (
    id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), task TEXT REFERENCES tasks(id), name TEXT NOT NULL, type TEXT NOT NULL,
    size TEXT NOT NULL, blob TEXT NOT NULL REFERENCES blobs(id), by TEXT NOT NULL REFERENCES members(id), at INTEGER NOT NULL, deleted INTEGER
  );
  CREATE INDEX files_task ON files(task);
  CREATE TABLE savedViews (id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL, type TEXT NOT NULL, filters TEXT NOT NULL, deleted INTEGER);
  CREATE TABLE activity (
    id TEXT PRIMARY KEY, by TEXT NOT NULL REFERENCES members(id), verb TEXT NOT NULL, task TEXT, project TEXT, at INTEGER NOT NULL, extra TEXT NOT NULL
  );
  CREATE INDEX activity_at ON activity(at);
  CREATE TABLE notifs (
    id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES members(id), type TEXT NOT NULL, by TEXT, task TEXT, project TEXT, text TEXT NOT NULL,
    snippet TEXT NOT NULL, at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX notifs_user ON notifs(user, at);
  CREATE TABLE favs (user TEXT NOT NULL REFERENCES members(id), item TEXT NOT NULL, PRIMARY KEY (user, item));
  `,
  // The labels that used to be fixed, with the ids tasks already store.
  `
  CREATE TABLE labels (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, deleted INTEGER);
  INSERT INTO labels (id, name, color) VALUES
    ('design', 'Design', 'violet'), ('frontend', 'Frontend', 'blue'), ('backend', 'Backend', 'teal'), ('research', 'Research', 'amber'),
    ('content', 'Content', 'rose'), ('bug', 'Bug', 'red'), ('qa', 'QA', 'green'), ('growth', 'Growth', 'orange');
  `,
  // Two-factor sign-in, key limits and the sign-in log.
  `
  ALTER TABLE members ADD COLUMN totp TEXT;
  ALTER TABLE members ADD COLUMN totpStep INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE members ADD COLUMN recovery TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE api_keys ADD COLUMN readonly INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE api_keys ADD COLUMN expires INTEGER;
  CREATE TABLE signins (id TEXT PRIMARY KEY, at INTEGER NOT NULL, email TEXT NOT NULL, result TEXT NOT NULL, dev TEXT NOT NULL, ip TEXT NOT NULL);
  CREATE INDEX signins_at ON signins(at);
  `,
  'ALTER TABLE comments ADD COLUMN edited INTEGER;',
  `
  CREATE TABLE times (
    id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), by TEXT NOT NULL REFERENCES members(id), at INTEGER NOT NULL,
    date TEXT NOT NULL, mins INTEGER NOT NULL, note TEXT NOT NULL, deleted INTEGER
  );
  CREATE INDEX times_task ON times(task);
  `,
  // Following, reminders, webhooks and calendar feeds.
  `
  CREATE TABLE follows (user TEXT NOT NULL REFERENCES members(id), item TEXT NOT NULL, PRIMARY KEY (user, item));
  ALTER TABLE tasks ADD COLUMN reminded TEXT;
  ALTER TABLE members ADD COLUMN webhook TEXT;
  ALTER TABLE members ADD COLUMN calendar TEXT;
  `,
  // Apps connected with OAuth, and GitHub pull requests.
  `
  CREATE TABLE oauth_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
  ALTER TABLE api_keys ADD COLUMN client TEXT;
  ALTER TABLE api_keys ADD COLUMN refresh TEXT;
  ALTER TABLE tasks ADD COLUMN prs TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE ws ADD COLUMN github TEXT;
  `,
  // Automatic scheduling, baselines and the file repository. New uploads are files on disk; older ones stay in 'blobs'.
  `
  ALTER TABLE tasks ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE baselines (
    id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL, by TEXT NOT NULL REFERENCES members(id),
    at INTEGER NOT NULL, items TEXT NOT NULL, deleted INTEGER
  );
  ALTER TABLE files ADD COLUMN folder TEXT NOT NULL DEFAULT '';
  ALTER TABLE files ADD COLUMN bytes INTEGER NOT NULL DEFAULT 0;
  UPDATE files SET bytes = (SELECT length(data) FROM blobs WHERE id = files.blob);
  ALTER TABLE blobs ADD COLUMN gone INTEGER;
  ALTER TABLE ws ADD COLUMN limits TEXT NOT NULL DEFAULT '{}';
  `,
  // Board columns per project.
  `
  ALTER TABLE projects ADD COLUMN columns TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE tasks ADD COLUMN col TEXT;
  `,
  // Custom fields per project, and their values on tasks.
  `
  ALTER TABLE projects ADD COLUMN fields TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE tasks ADD COLUMN custom TEXT NOT NULL DEFAULT '{}';
  `,
  // Relations between tasks, tasks in milestones, and project pages. Milestones had no id until now.
  `
  ALTER TABLE tasks ADD COLUMN rels TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE tasks ADD COLUMN milestone TEXT;
  UPDATE projects SET milestones =
    (SELECT json_group_array(json_set(value, '$.id', 'ms' || key)) FROM json_each(projects.milestones));
  CREATE TABLE pages (
    id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, body TEXT NOT NULL,
    by TEXT NOT NULL REFERENCES members(id), at INTEGER NOT NULL, updated INTEGER NOT NULL, deleted INTEGER
  );
  CREATE INDEX pages_project ON pages(project);
  `,
  // Milestones became phases: a stretch of time with a start and an end. People's saved views name the field too.
  `
  ALTER TABLE projects RENAME COLUMN milestones TO phases;
  ALTER TABLE tasks RENAME COLUMN milestone TO phase;
  UPDATE projects SET phases = (SELECT json_group_array(json_object(
    'id', value ->> '$.id', 'name', value ->> '$.name', 'start', value ->> '$.start', 'end', value ->> '$.date')) FROM json_each(projects.phases));
  UPDATE members SET settings = replace(settings, '"milestone"', '"phase"');
  UPDATE savedViews SET filters = replace(filters, '"milestone"', '"phase"');
  `,
  // Days off for the workspace, and working days to wait after a blocker: { blocker id: days }.
  `
  ALTER TABLE ws ADD COLUMN holidays TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE tasks ADD COLUMN lags TEXT NOT NULL DEFAULT '{}';
  `,
  // Notifications still to be sent by email or webhook.
  `
  CREATE TABLE deliveries (
    id INTEGER PRIMARY KEY, notif TEXT NOT NULL REFERENCES notifs(id) ON DELETE CASCADE, channel TEXT NOT NULL,
    at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX deliveries_at ON deliveries(at);
  CREATE INDEX deliveries_notif ON deliveries(notif);
  `,
];
const BACKUPS = 7;
const KEEP = (BACKUPS + 1) * 864e5;

const JSON_COLS = new Set([
  'members',
  'perms',
  'phases',
  'labels',
  'subtasks',
  'deps',
  're',
  'filters',
  'settings',
  'recovery',
  'redirects',
  'prs',
  'columns',
  'fields',
  'custom',
  'rels',
  'items',
  'limits',
  'holidays',
  'lags',
]);
const BOOL_COLS = new Set(['archived', 'read', 'readonly', 'auto']);
const decode = row => {
  if (!row) return null;
  const o = {};
  for (const [k, v] of Object.entries(row)) o[k] = JSON_COLS.has(k) ? JSON.parse(v) : BOOL_COLS.has(k) ? !!v : v;
  return o;
};
const encode = (k, v) => (JSON_COLS.has(k) ? JSON.stringify(v) : typeof v === 'boolean' ? +v : (v ?? null));

/* The app was called Docket before 1.2. Leaving WAL mode first folds pending writes into the one file that moves. */
function adoptOldName(old, file) {
  if (fs.existsSync(file) || !fs.existsSync(old)) return;
  const sql = new DatabaseSync(old);
  const { journal_mode: mode } = sql.prepare('PRAGMA journal_mode = DELETE').get();
  sql.close();
  if (mode !== 'delete') throw new Error(`${old} is in use. Stop the old server first`);
  fs.renameSync(old, file);
}

export function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, 'slate.db');
  const filesDir = path.join(dataDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true, mode: 0o700 });
  adoptOldName(path.join(dataDir, 'docket.db'), file);
  const sql = new DatabaseSync(file);
  sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = FULL;');
  const cache = new Map();
  const prep = q => cache.get(q) || cache.set(q, sql.prepare(q)).get(q);

  const backupDir = path.join(dataDir, 'backups');
  const backups = () =>
    (fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : []).filter(f => /^slate-\d{4}-\d\d-\d\d\.db$/.test(f)).sort(); // prettier-ignore

  const db = {
    filePath: blob => path.join(filesDir, blob),
    all: (q, ...a) =>
      prep(q)
        .all(...a)
        .map(decode),
    get: (q, ...a) => decode(prep(q).get(...a)),
    run: (q, ...a) => prep(q).run(...a),
    // Table and column names below always come from server code, never from a request.
    row: (table, id) => db.get(`SELECT * FROM ${table} WHERE id = ?`, id),
    insert(table, o) {
      const ks = Object.keys(o);
      db.run(`INSERT INTO ${table} (${ks.map(k => `"${k}"`)}) VALUES (${ks.map(() => '?')})`, ...ks.map(k => encode(k, o[k])));
    },
    update(table, id, o) {
      const ks = Object.keys(o);
      if (ks.length) db.run(`UPDATE ${table} SET ${ks.map(k => `"${k}" = ?`)} WHERE id = ?`, ...ks.map(k => encode(k, o[k])), id);
    },
    tx(fn) {
      sql.exec('BEGIN IMMEDIATE');
      try {
        const r = fn();
        sql.exec('COMMIT');
        return r;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
    /* Deleted rows stay a day so Undo can bring them back intact, then go for good. */
    purge(before = Date.now() - 864e5) {
      // Daily copies are rotated by number, so after a pause the oldest can be older than KEEP.
      const unneeded = Math.min(Date.now() - KEEP, ...backups().map(f => fs.statSync(path.join(backupDir, f)).mtimeMs));
      db.tx(() => {
        const old = 'deleted < ?';
        for (const c of ['comments', 'times']) db.run(`DELETE FROM ${c} WHERE ${old} OR task IN (SELECT id FROM tasks WHERE ${old})`, before, before);
        db.run(`DELETE FROM files WHERE ${old}`, before);
        db.run(`UPDATE files SET task = NULL WHERE task IN (SELECT id FROM tasks WHERE ${old})`, before);
        db.run(`DELETE FROM tasks WHERE ${old}`, before);
        db.run(`DELETE FROM savedViews WHERE ${old}`, before);
        db.run(`DELETE FROM pages WHERE ${old}`, before);
        db.run(`DELETE FROM baselines WHERE ${old}`, before);
        db.run(`DELETE FROM projects WHERE ${old}`, before);
        db.run(`DELETE FROM teams WHERE ${old}`, before);
        db.run(
          `UPDATE tasks SET labels = (SELECT json_group_array(value) FROM json_each(tasks.labels) WHERE value NOT IN (SELECT id FROM labels WHERE ${old}))
           WHERE EXISTS (SELECT 1 FROM json_each(tasks.labels) WHERE value IN (SELECT id FROM labels WHERE ${old}))`,
          before,
          before,
        );
        db.run(`DELETE FROM labels WHERE ${old}`, before);
        // A file on disk outlives the backups that still name it.
        db.run('UPDATE blobs SET gone = ? WHERE gone IS NULL AND id NOT IN (SELECT blob FROM files)', Date.now());
        db.run('DELETE FROM blobs WHERE gone < ? OR (gone IS NOT NULL AND length(data) > 0)', unneeded);
        db.run('DELETE FROM sessions WHERE expires < ?', Date.now());
        db.run('DELETE FROM tokens WHERE expires < ?', Date.now());
        // Access unused for 90 days, and registrations that never led to any. The rest stay: apps keep using theirs to reconnect.
        db.run('DELETE FROM api_keys WHERE client IS NOT NULL AND expires < ?', Date.now() - 90 * 864e5);
        db.run('DELETE FROM oauth_clients WHERE used = 0 AND created < ?', Date.now() - 864e5);
        db.run('DELETE FROM signins WHERE at < ?', Date.now() - 90 * 864e5);
      });
      // Bytes no row names: deleted long ago, or an upload cut short. Recent ones may belong to an upload in progress or a newer database.
      const known = new Set(db.all('SELECT id FROM blobs').map(b => b.id));
      for (const f of fs.readdirSync(filesDir)) {
        const at = fs.statSync(path.join(filesDir, f), { throwIfNoEntry: false })?.mtimeMs;
        if (!known.has(f) && at < unneeded) fs.rmSync(path.join(filesDir, f), { force: true });
      }
    },
    /* Once a day, a consistent copy in DATA_DIR/backups. The newest few are kept. */
    backup() {
      const to = path.join(backupDir, `slate-${new Date().toISOString().slice(0, 10)}.db`);
      if (fs.existsSync(to)) return;
      fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      const part = to + '.part'; // renamed when complete, so a crash never leaves half a backup under a real name
      fs.rmSync(part, { force: true });
      sql.prepare('VACUUM INTO ?').run(part);
      fs.renameSync(part, to);
      for (const f of backups().slice(0, -BACKUPS)) fs.rmSync(path.join(backupDir, f));
    },
    close: () => sql.close(),
  };

  const done = sql.prepare('PRAGMA user_version').get().user_version;
  for (let i = done; i < MIGRATIONS.length; i++)
    db.tx(() => {
      sql.exec(MIGRATIONS[i]);
      sql.exec(`PRAGMA user_version = ${i + 1}`);
    });
  db.purge();
  return db;
}
