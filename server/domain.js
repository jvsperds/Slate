/* The only write path. The app, the REST API and MCP all call apply(), so validation, permissions,
   activity and notifications are decided here once. */
import {
  EMOJIS,
  FILE_TYPES,
  FTYPES,
  LABEL_COLORS,
  MAX_FILE,
  PCOLORS,
  PERMS,
  PRIOS,
  PR,
  PSTAT,
  RECURS,
  RELS,
  STATUSES,
  TEAMS_SEED,
  colOf,
  colsOf,
  columnsError,
  fieldValue,
  fieldsError,
  fmtMb,
  fmtMins,
  MAX_LAG,
  isDate as date,
  nextDue,
} from '../src/core/constants.js';
import { HttpError, newId } from './auth.js';
import { schedule } from './schedule.js';

const VIEW = 0,
  COMMENT = 1,
  EDIT = 2,
  FULL = 3;
const isAdmin = u => u.role === 'Owner' || u.role === 'Admin';
const deny = (msg = "You don't have permission to do that") => {
  throw new HttpError(403, msg);
};

/* ---------- field validation: each returns true when the value is acceptable ---------- */
const ID = /^[\w-]{1,64}$/;
const str =
  (max, min = 0) =>
  v =>
    typeof v === 'string' && v.length <= max && v.trim().length >= min;
const re = r => v => typeof v === 'string' && r.test(v);
const oneOf = list => v => list.includes(v);
const nil = f => v => v === null || f(v);
const list =
  (f, max = 500) =>
  v =>
    Array.isArray(v) && v.length <= max && v.every(f);
const bool = v => typeof v === 'boolean';
const num = v => Number.isFinite(v);
const id = re(ID);
const shape = (fields, required) => v =>
  !!v && typeof v === 'object' && !Array.isArray(v) && required.every(k => k in v) && Object.keys(v).every(k => Object.hasOwn(fields, k) && fields[k](v[k]));
/* A path such as Contracts/2026; '' is the top level. */
const folder = v => v === '' || (str(300)(v) && v.split('/').every(s => s && s === s.trim() && s !== '.' && s !== '..'));
const megabytes = max => v => Number.isInteger(v) && v >= 0 && v <= max;
const icon = re(/^[a-z0-9-]{1,40}$/);
const color = re(/^#[0-9A-Fa-f]{6}$/);

const FIELDS = {
  ws: {
    name: str(80, 1),
    c: color,
    limits: shape({ total: megabytes(1e8), project: megabytes(1e8), file: megabytes(MAX_FILE) }, ['total', 'project', 'file']),
    holidays: list(shape({ date, name: str(60) }, ['date', 'name'])),
  },
  members: {
    name: str(80, 1),
    title: str(80),
    c: color,
    tz: str(60),
    role: oneOf(['Admin', 'Member', 'Guest']),
    team: v => v === '' || id(v),
  },
  teams: { name: str(80, 1), icon, c: color, desc: str(500) },
  labels: { name: str(40, 1), color: oneOf(LABEL_COLORS) },
  projects: {
    key: re(/^[A-Z][A-Z0-9]{0,9}$/),
    name: str(120, 1),
    icon,
    color: oneOf(Object.keys(PCOLORS)),
    status: oneOf(Object.keys(PSTAT)),
    team: v => v === '' || id(v),
    lead: nil(id),
    start: nil(date),
    due: nil(date),
    members: list(id),
    perms: v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, p]) => id(k) && PERMS.includes(p)),
    access: oneOf(['workspace', 'private']),
    desc: str(5000),
    phases: list(shape({ id, name: str(200, 1), start: nil(date), end: date }, ['id', 'name', 'end'])),
    archived: bool,
    archivedAt: nil(num),
    columns: list(shape({ id, name: str(40, 1), status: oneOf(STATUSES.map(s => s.id)) }, ['id', 'name', 'status']), 30),
    fields: list(
      shape({ id, name: str(40, 1), type: oneOf(Object.keys(FTYPES)), options: list(shape({ id, name: str(60, 1) }, ['id', 'name']), 100) }, [
        'id',
        'name',
        'type',
      ]),
      50,
    ),
  },
  tasks: {
    project: id,
    title: str(500, 1),
    status: oneOf(STATUSES.map(s => s.id)),
    col: nil(id),
    assignee: nil(id),
    priority: oneOf(PRIOS.map(p => p.id)),
    start: nil(date),
    due: nil(date),
    labels: list(id),
    subtasks: list(shape({ id, title: str(500, 1), done: bool, assignee: nil(id), due: nil(date), note: str(10000) }, ['id', 'title', 'done'])),
    deps: list(id),
    lags: v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, n]) => id(k) && Number.isInteger(n) && n >= 0 && n <= MAX_LAG),
    rels: list(shape({ type: oneOf(Object.keys(RELS)), task: id }, ['type', 'task'])),
    phase: nil(id),
    desc: str(200000),
    estimate: nil(str(20)),
    recur: nil(oneOf(RECURS)),
    // Each value is checked against its field in setCustom().
    custom: v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 200 && Object.keys(v).every(id),
    order: num,
    auto: bool,
    archived: bool,
    archivedAt: nil(num),
  },
  comments: { task: id, text: str(10000, 1), re: v => !!v && typeof v === 'object' && Object.values(v).every(list(id)) },
  times: { task: id, date, mins: v => Number.isInteger(v) && v > 0 && v <= 10000, note: str(500) },
  files: { project: id, task: nil(id), name: str(255, 1), type: oneOf(FILE_TYPES), blob: id, folder },
  baselines: { project: id, name: str(120, 1) },
  savedViews: {
    project: id,
    name: str(120, 1),
    type: oneOf(['list', 'board', 'table']),
    filters: list(shape({ f: str(80, 1), op: oneOf(['is', 'not']), v: list(str(64)) }, ['f', 'op', 'v']), 50),
  },
  pages: { project: id, title: str(200, 1), body: str(200000) },
  notifs: { read: bool },
};
/* Fields the server owns or that only the client shows. They are ignored, not rejected, so the app can keep optimistic values. */
const IGNORED = new Set([
  'id',
  'fav',
  'follow',
  'private',
  'seq',
  'last',
  'attachments',
  'created',
  'createdBy',
  'updated',
  'completedAt',
  'prevStatus',
  'by',
  'at',
  'edited',
  'prs',
  'size',
  'bytes',
  'items',
  'used',
  'key',
  // An app that was open during the update to phases still sends these.
  'milestone',
  'milestones',
]);
/* Megabytes; 0 is no limit, except for one file, where it is the most the server takes. */
const MB = 1024 * 1024;
const LIMITS = { total: 5120, project: 0, file: 100 };
const SETTINGS = ['prefs', 'views', 'projOrder', 'recentSearches', 'notifPrefs', 'collapsed'];

export const DEFAULTS = {
  teams: { icon: 'users', c: '#6B7280', desc: '' },
  labels: { color: 'gray' },
  projects: {
    icon: 'folder',
    color: 'indigo',
    status: 'planning',
    team: '',
    lead: null,
    start: null,
    due: null,
    members: [],
    perms: {},
    access: 'workspace',
    desc: '',
    phases: [],
    columns: [],
    fields: [],
    archived: false,
    archivedAt: null,
  },
  tasks: {
    status: 'todo',
    col: null,
    assignee: null,
    priority: 'none',
    start: null,
    due: null,
    labels: [],
    subtasks: [],
    deps: [],
    lags: {},
    rels: [],
    phase: null,
    desc: '',
    estimate: null,
    recur: null,
    custom: {},
    auto: false,
    archived: false,
    archivedAt: null,
  },
  comments: { re: {} },
  times: { note: '' },
  files: { folder: '' },
  savedViews: { filters: [] },
  pages: { body: '' },
};
const REQUIRED = {
  teams: ['name'],
  labels: ['name'],
  projects: ['name'],
  tasks: ['project', 'title'],
  comments: ['task', 'text'],
  times: ['task', 'date', 'mins'],
  files: ['project', 'name', 'type', 'blob'],
  baselines: ['project', 'name'],
  savedViews: ['project', 'name', 'type'],
  pages: ['project', 'title'],
};
/* Parents before children, so one batch can add a project and its tasks. */
const ORDER = ['ws', 'user', 'teams', 'labels', 'members', 'projects', 'tasks', 'comments', 'times', 'files', 'baselines', 'savedViews', 'pages', 'notifs'];
const PHASE = { add: 0, set: 1, del: 2 };

export function clean(c, set) {
  const out = {};
  for (const [k, v] of Object.entries(set || {})) {
    if (Object.hasOwn(FIELDS[c], k)) {
      if (!FIELDS[c][k](v)) throw new HttpError(400, `Invalid value for ${k}`);
      out[k] = v;
    } else if (!IGNORED.has(k)) throw new HttpError(400, `Unknown field ${k}`);
  }
  return out;
}

/* `onNotifs` gets each new notification once it is saved. */
export function createDomain(db, onNotifs = () => {}) {
  const live = (table, i) => {
    const r = i && db.row(table, i);
    return r && !r.deleted ? r : null;
  };
  const mentionedIn = text =>
    db
      .all("SELECT id, name FROM members WHERE status = 'active'")
      .filter(m => text.includes('@' + m.name))
      .map(m => m.id);
  const memberName = i => db.row('members', i)?.name || 'someone';

  /* ---------- permissions ---------- */
  function level(u, p) {
    if (!p || p.deleted) return -1;
    const invited = p.lead === u.id || p.members.includes(u.id);
    if (!invited && (p.access === 'private' || u.role === 'Guest')) return -1;
    if (p.lead === u.id || isAdmin(u)) return FULL;
    if (invited && p.perms[u.id]) return PERMS.indexOf(p.perms[u.id]);
    return invited && u.role !== 'Guest' ? EDIT : COMMENT;
  }
  function need(u, projectId, min) {
    const p = live('projects', projectId);
    const l = level(u, p);
    if (l < VIEW) throw new HttpError(404, 'Project not found');
    if (l < min) deny(`You need "${PERMS[min]}" access to ${p.name} to do that`);
    return p;
  }

  /* ---------- one batch of changes ---------- */
  function apply(u, ops) {
    if (!Array.isArray(ops) || ops.length > 5000) throw new HttpError(400, 'Expected a list of changes');
    for (const o of ops) if (!o || !ORDER.includes(o.c) || !(o.t in PHASE) || !ID.test(o.id)) throw new HttpError(400, 'Malformed change');
    const sorted = ops.map((o, i) => ({ o, i })).sort((a, b) => PHASE[a.o.t] - PHASE[b.o.t] || ORDER.indexOf(a.o.c) - ORDER.indexOf(b.o.c) || a.i - b.i);
    const sent = [];
    const reply = db.tx(() => {
      const touched = new Map();
      const cx = {
        u,
        now: Date.now(),
        touch: (c, i) => touched.set(c + ':' + i, { c, id: i }),
        log(verb, t, project, extra = '') {
          const i = newId('a');
          db.insert('activity', { id: i, by: u.id, verb, task: t?.id || null, project: project || t?.project || null, at: Date.now(), extra });
          cx.touch('activity', i);
        },
        notify(user, type, text, t, snippet = '') {
          const m = user && user !== u.id && db.row('members', user);
          if (!m || m.status !== 'active' || m.settings.notifPrefs?.[type] === false || level(m, db.row('projects', t.project)) < VIEW) return;
          sent.push(addNotif(user, type === 'status' ? 'update' : type, u.id, t, text, snippet));
        },
      };
      db.run('PRAGMA defer_foreign_keys = ON');
      for (const { o } of sorted) write[o.c](cx, o);
      reschedule(cx, touched);
      db.run('UPDATE ws SET v = v + 1');
      return { v: version(), touched: [...touched.values()] };
    });
    if (sent.length) onNotifs(sent);
    return reply;
  }
  /* Moves the automatic tasks that a changed task leaves in the wrong place. */
  function reschedule(cx, touched) {
    const projects = new Set([...touched.values()].map(r => (r.c === 'tasks' ? db.row('tasks', r.id)?.project : r.c === 'projects' && r.id)));
    const { holidays } = db.get('SELECT holidays FROM ws');
    const off = new Set(holidays.map(h => h.date));
    for (const { project } of projects.size || cx.newHolidays ? db.all('SELECT DISTINCT project FROM tasks WHERE auto = 1 AND deleted IS NULL') : []) {
      if (!cx.newHolidays && !projects.has(project)) continue;
      for (const { id, ...dates } of schedule(db.all('SELECT * FROM tasks WHERE project = ? AND deleted IS NULL', project), off)) {
        db.update('tasks', id, { ...dates, updated: cx.now });
        cx.touch('tasks', id);
        cx.log('rescheduled', { id, project }, null, `to ${dates.start} – ${dates.due}`);
      }
    }
  }
  function addNotif(user, type, by, t, text, snippet = '') {
    const n = { id: newId('n'), user, type, by, task: t.id, project: t.project, text, snippet: snippet.slice(0, 200), at: Date.now() };
    db.insert('notifs', n);
    return n;
  }
  /* Tells people about open tasks due by tomorrow, and once more when they are late. Runs every hour; it is their
     morning, from 8:00, that counts. Tasks more than a week late are left alone, so an import does not cause a flood. */
  function remind(now = Date.now()) {
    const sent = [];
    db.tx(() => {
      for (const m of db.all("SELECT * FROM members WHERE status = 'active'")) {
        if (m.settings.notifPrefs?.due === false) continue;
        let local;
        try {
          local = new Date(now).toLocaleString('sv-SE', { timeZone: m.tz });
        } catch {
          local = new Date(now).toLocaleString('sv-SE'); // not known yet: the server's own zone
        }
        if (+local.slice(11, 13) < 8) continue;
        const day = n => new Date(Date.parse(local.slice(0, 10)) + n * 864e5).toISOString().slice(0, 10);
        const due = db.all(
          "SELECT * FROM tasks WHERE assignee = ? AND due BETWEEN ? AND ? AND status <> 'done' AND archived = 0 AND deleted IS NULL ORDER BY due",
          m.id,
          day(-7),
          day(1),
        );
        for (const t of due) {
          const mark = `${m.id} ${t.due} ${t.due < day(0) ? 'late' : 'soon'}`;
          const p = db.row('projects', t.project);
          if (t.reminded === mark || p.archived || level(m, p) < VIEW) continue;
          db.update('tasks', t.id, { reminded: mark });
          sent.push(addNotif(m.id, 'update', null, t, t.due < day(0) ? 'is overdue' : t.due === day(0) ? 'is due today' : 'is due tomorrow', `Due ${t.due}`));
        }
      }
      if (sent.length) db.run('UPDATE ws SET v = v + 1');
    });
    if (sent.length) onNotifs(sent);
  }
  /* What a member's calendar feed shows: their open tasks with a due date. */
  const calendarOf = m =>
    db
      .all("SELECT * FROM tasks WHERE assignee = ? AND due IS NOT NULL AND status <> 'done' AND archived = 0 AND deleted IS NULL ORDER BY due", m.id)
      .map(t => ({ ...t, p: db.row('projects', t.project) }))
      .filter(t => !t.p.archived && level(m, t.p) >= VIEW)
      .map(({ p, ...t }) => ({ ...t, projectName: p.name }));
  /* Records a pull request on the tasks it names, and completes them when it merges. The owner is shown as the author.
     A repeated event does not close a task that was opened again. */
  function linkPr({ closes, ...pr }, keys) {
    const owner = db.get("SELECT * FROM members WHERE role = 'Owner'");
    const done = [];
    db.tx(() => {
      for (const key of keys) {
        const t = db.get('SELECT * FROM tasks WHERE key = ? AND deleted IS NULL', key);
        if (!t) continue;
        const old = t.prs.find(x => x.url === pr.url);
        if (closes && old?.state !== 'merged' && t.status !== 'done') done.push(t.id);
        db.update('tasks', t.id, { prs: old ? t.prs.map(x => (x === old ? pr : x)) : [...t.prs, pr] });
      }
      db.run('UPDATE ws SET v = v + 1');
    });
    if (done.length) apply(owner, done.map(id => ({ c: 'tasks', t: 'set', id, set: { status: 'done' } }))); // prettier-ignore
  }
  const version = () => db.get('SELECT v FROM ws').v;

  /* add on a deleted row restores it (Undo) and keeps its original author and dates; add on a live one is a retried request. */
  function upsert(cx, o, table, may, extra = () => ({})) {
    const set = clean(table, o.set);
    const old = db.row(table, o.id);
    if (old && !old.deleted) return { old, set, kind: 'set' };
    if (o.t !== 'add') {
      cx.touch(table, o.id); // edited here, deleted elsewhere: the reply tells the client it is gone
      return { kind: 'gone' };
    }
    if (old) {
      may(old, set);
      db.update(table, o.id, { ...set, deleted: null });
      cx.touch(table, o.id);
      return { old, set, kind: 'restored' };
    }
    for (const k of REQUIRED[table]) if (!(k in set)) throw new HttpError(400, `${k} is required`);
    const row = { id: o.id, ...DEFAULTS[table], ...set, ...extra(set) };
    may(null, row);
    db.insert(table, row);
    cx.touch(table, o.id);
    return { row, set, kind: 'added' };
  }
  const changes = (old, set) => Object.fromEntries(Object.entries(set).filter(([k, v]) => JSON.stringify(old[k]) !== JSON.stringify(v)));
  const softDelete = (cx, table, where, ...args) => {
    for (const r of db.all(`SELECT id FROM ${table} WHERE deleted IS NULL AND ${where}`, ...args)) {
      db.run(`UPDATE ${table} SET deleted = ? WHERE id = ?`, cx.now, r.id);
      cx.touch(table, r.id);
    }
  };
  /* Favorites and following belong to the person, not the item, so anyone who can see it may set them. */
  function setFav(cx, o, table) {
    for (const [field, marks] of Object.entries({ fav: 'favs', follow: 'follows' })) {
      if (typeof o.set?.[field] !== 'boolean') continue;
      if (o.set[field]) db.run(`INSERT OR IGNORE INTO ${marks} (user, item) VALUES (?, ?)`, cx.u.id, o.id);
      else db.run(`DELETE FROM ${marks} WHERE user = ? AND item = ?`, cx.u.id, o.id);
      cx.touch(table, o.id);
    }
  }
  const followers = t => db.all('SELECT user FROM follows WHERE item = ?', t.id).map(f => f.user);
  function checkPeople(...ids) {
    for (const i of ids)
      if (i && !['active', 'invited'].includes(db.row('members', i)?.status)) throw new HttpError(400, 'That person is not in this workspace');
  }
  function freeKey(name) {
    const words = name
      .toUpperCase()
      .split(/\s+/)
      .map(w => w.replace(/[^A-Z]/g, ''));
    let k = words
      .map(w => w[0] || '')
      .join('')
      .slice(0, 3);
    if (k.length < 2) k = words.join('').slice(0, 3) || 'PRJ';
    let out = k;
    for (let n = 2; db.get('SELECT 1 FROM projects WHERE key = ?', out); n++) out = k + n;
    return out;
  }
  function takeKey(projectId) {
    const p = db.row('projects', projectId);
    db.update('projects', p.id, { seq: p.seq + 1 });
    return `${p.key}-${p.seq + 1}`;
  }
  function checkTask(t) {
    checkPeople(t.assignee, ...t.subtasks.map(s => s.assignee));
    if (t.start && t.due && t.start > t.due) throw new HttpError(400, 'The start date is after the due date');
    if (t.deps.includes(t.id)) throw new HttpError(400, "A task can't block itself");
  }
  /* Refuses blockers that already wait for this task, directly or through others. */
  function checkLoop(taskId, added) {
    const seen = new Set();
    const next = [...added];
    while (next.length) {
      const i = next.pop();
      if (i === taskId) throw new HttpError(400, 'These tasks would block each other');
      if (seen.has(i)) continue;
      seen.add(i);
      next.push(...(live('tasks', i)?.deps || []));
    }
  }

  /* A label deleted a moment ago is dropped quietly: the sender may not know yet. */
  function useLabels(set) {
    if (!set?.labels) return;
    set.labels = [...new Set(set.labels)].filter(i => {
      const l = db.row('labels', i);
      if (!l) throw new HttpError(400, 'Label not found');
      return !l.deleted;
    });
  }

  /* Merges `set.custom` into the values a task has; null clears one. Values of fields the project no longer has stay as
     they are, so undoing a deletion or moving the task back brings them back. New ones for such a field, or for a person
     who left, are dropped quietly: the sender may not know yet. */
  function setCustom(p, was, set) {
    if (!set.custom) return;
    const out = { ...was };
    for (const [i, v] of Object.entries(set.custom)) {
      const f = p.fields.find(x => x.id === i);
      if (JSON.stringify(v) === JSON.stringify(was[i]) || (!f && v !== null)) continue;
      let to = f ? fieldValue(f, v) : null;
      if (to === undefined) throw new HttpError(400, `Invalid value for ${f.name}`);
      if (f?.type === 'person' && to && !['active', 'invited'].includes(db.row('members', to)?.status)) to = null;
      if (to === null) delete out[i];
      else out[i] = to;
    }
    set.custom = out;
  }

  /* A relation is only added to a task the sender can see. Ones to a deleted task stay, so undoing the deletion brings them back. */
  function useRels(cx, t, was, set) {
    if (!set.rels) return;
    const same = a => b => a.type === b.type && a.task === b.task;
    set.rels = set.rels.filter((r, i, all) => all.findIndex(same(r)) === i);
    for (const r of set.rels) {
      if (r.task === t) throw new HttpError(400, "A task can't be related to itself");
      if (was.some(same(r))) continue;
      const other = live('tasks', r.task);
      if (!other || level(cx.u, live('projects', other.project)) < VIEW) throw new HttpError(404, 'Task not found');
      if (r.type === 'part' && other.rels.some(same({ type: 'part', task: t }))) throw new HttpError(400, `${other.key} is already part of this task`);
    }
  }
  /* A phase of another project, or one deleted a moment ago, is dropped quietly: the sender may not know yet. */
  const usePhase = (p, set) => {
    if (set.phase && !p.phases.some(m => m.id === set.phase)) set.phase = null;
  };

  /* A lag goes with its blocker. */
  const useLags = (set, deps) => {
    if (set.lags) set.lags = Object.fromEntries(Object.entries(set.lags).filter(([d, n]) => n && deps.includes(d)));
  };
  function setTask(cx, old, set) {
    if (set.deps && !set.lags) set.lags = old.lags;
    useLags(set, set.deps || old.deps);
    const was = colOf(db.row('projects', old.project), old);
    const p = db.row('projects', set.project || old.project);
    if (p && (set.status || set.project)) set.status = colOf(p, { ...old, ...set }).status;
    if (p) setCustom(p, old.custom, set);
    if (p && p.id !== old.project) set.phase ??= null;
    if (p && set.phase !== old.phase) usePhase(p, set);
    useRels(cx, old.id, old.rels, set);
    const ch = changes(old, set);
    if (ch.project) {
      need(cx.u, ch.project, EDIT);
      ch.key = takeKey(ch.project);
      cx.touch('projects', ch.project);
      cx.touch('projects', old.project); // what it blocked there may move
    }
    if (!Object.keys(ch).length) return;
    const t = { ...old, ...ch };
    checkTask(t);
    if (ch.deps) checkLoop(t.id, ch.deps.filter(d => !old.deps.includes(d))); // prettier-ignore
    if ('start' in ch && old.auto && !('auto' in set)) ch.auto = false; // a start picked by hand wins
    if (ch.status) Object.assign(ch, ch.status === 'done' ? { completedAt: cx.now, prevStatus: old.status } : { completedAt: null });
    ch.updated = cx.now;
    db.update('tasks', old.id, ch);
    cx.touch('tasks', old.id);
    if (ch.project)
      for (const f of db.all('SELECT id FROM files WHERE task = ?', old.id)) {
        db.update('files', f.id, { project: ch.project });
        cx.touch('files', f.id);
      }

    const now = colOf(p, t);
    const moved = ch.status || (!ch.project && was.id !== now.id);
    if (ch.status === 'done') cx.log('completed', t);
    else if (moved) cx.log('moved', t, null, `from ${was.name} to ${now.name}`);
    if (moved) for (const m of new Set([t.assignee, ...followers(t)])) cx.notify(m, 'status', ch.status === 'done' ? 'completed' : `moved to ${now.name}`, t);
    if (ch.status && (ch.status === 'done' || old.status === 'done'))
      for (const r of t.rels) {
        const parent = r.type === 'part' && live('tasks', r.task);
        // Its title stays out of other projects: people there may not see this one.
        const title = parent?.project === t.project ? `“${t.title}”` : '';
        if (parent) cx.log(ch.status === 'done' ? 'completed child task on' : 'reopened child task on', parent, null, title);
      }
    if ('assignee' in ch) {
      cx.log('assigned', t, null, ch.assignee ? `to ${memberName(ch.assignee)}` : '(unassigned)');
      cx.notify(ch.assignee, 'assign', 'assigned you', t, t.due ? `Due ${t.due}` : '');
    }
    if (ch.priority) cx.log('changed priority of', t, null, `to ${PR[ch.priority].name}`);
    if ('due' in ch) cx.log('changed due date of', t, null, ch.due ? `to ${ch.due}` : '(cleared)');
    if ('start' in ch) cx.log('changed start date of', t, null, ch.start ? `to ${ch.start}` : '(cleared)');
    if (ch.project) cx.log('moved', t, null, `to ${db.row('projects', ch.project).name}`);
    if (ch.labels) cx.log('updated labels on', t);
    if (ch.title) cx.log('renamed', t, null, `to “${ch.title}”`);
    if ('recur' in ch) cx.log('set repeat on', t, null, ch.recur ? ch.recur.toLowerCase() : 'off');
    if ('estimate' in ch) cx.log('estimated', t, null, ch.estimate || 'none');
    if (ch.lags) cx.log('changed the lag of', t);
    if ('auto' in ch) cx.log(ch.auto ? 'turned on automatic scheduling for' : 'turned off automatic scheduling for', t);
    if (ch.deps) cx.log('updated dependencies of', t);
    if (ch.rels) cx.log('updated relations of', t);
    if ('phase' in ch && !ch.project) cx.log('changed phase of', t, null, ch.phase ? `to ${p.phases.find(m => m.id === ch.phase).name}` : '(cleared)');
    if (ch.custom) {
      const names = p.fields.filter(f => JSON.stringify(old.custom[f.id]) !== JSON.stringify(t.custom[f.id])).map(f => f.name);
      if (names.length) cx.log('updated fields of', t, null, `(${names.join(', ')})`);
    }
    if ('archived' in ch) cx.log(ch.archived ? 'archived' : 'restored', t);
    if (ch.subtasks)
      for (const s of ch.subtasks) {
        const was = old.subtasks.find(x => x.id === s.id);
        if (!was) cx.log('added subtask to', t, null, `“${s.title}”`);
        else if (was.done !== s.done) cx.log(s.done ? 'completed subtask on' : 'reopened subtask on', t, null, `“${s.title}”`);
        else if ((was.assignee || null) !== (s.assignee || null))
          cx.log('assigned a subtask on', t, null, s.assignee ? `to ${memberName(s.assignee)}` : '(unassigned)');
      }
    if (ch.status === 'done' && t.recur && t.due) {
      const due = nextDue(t.due, t.recur);
      const shift = t.start ? Date.parse(t.due) - Date.parse(t.start) : 0;
      write.tasks(cx, {
        t: 'add',
        id: newId('t'),
        set: {
          project: t.project,
          title: t.title,
          assignee: t.assignee,
          priority: t.priority,
          labels: t.labels,
          desc: t.desc,
          estimate: t.estimate,
          recur: t.recur,
          custom: t.custom,
          deps: [],
          due,
          start: t.start ? new Date(Date.parse(due) - shift).toISOString().slice(0, 10) : null,
          subtasks: t.subtasks.map(s => ({ ...s, done: false })),
        },
      });
    }
  }

  const write = {
    ws(cx, o) {
      if (!isAdmin(cx.u)) deny('Only admins can change workspace settings');
      const set = clean('ws', o.set);
      cx.newHolidays = 'holidays' in set;
      db.update('ws', 1, set);
    },
    user(cx, o) {
      const settings = db.row('members', cx.u.id).settings;
      for (const [k, v] of Object.entries(o.set || {})) {
        if (!SETTINGS.includes(k)) throw new HttpError(400, `Unknown setting ${k}`);
        settings[k] = v;
      }
      if (JSON.stringify(settings).length > 200000) throw new HttpError(413, 'Saved view settings are too large');
      db.update('members', cx.u.id, { settings });
    },
    members(cx, o) {
      const { u } = cx;
      const m = db.row('members', o.id);
      if (o.t !== 'set' || !m) deny('Members are added by invitation and removed from the Members page');
      const ch = changes(m, clean('members', o.set));
      if (o.id !== u.id && !isAdmin(u)) deny('Only admins can change other members');
      if (('role' in ch || 'team' in ch) && !isAdmin(u)) deny('Only admins can change roles and teams');
      if ('role' in ch && m.role === 'Owner') deny("The owner's role can't be changed");
      if (o.id !== u.id && ['name', 'title', 'c', 'tz'].some(k => k in ch)) deny('People edit their own profile');
      if (ch.team && !live('teams', ch.team)) throw new HttpError(400, 'Team not found');
      db.update('members', o.id, ch);
      cx.touch('members', o.id);
    },
    teams(cx, o) {
      if (!isAdmin(cx.u)) deny('Only admins can manage teams');
      if (o.t === 'del') {
        softDelete(cx, 'teams', 'id = ?', o.id);
        for (const table of ['members', 'projects'])
          for (const r of db.all(`SELECT id FROM ${table} WHERE team = ?`, o.id)) {
            db.update(table, r.id, { team: '' });
            cx.touch(table, r.id);
          }
        return;
      }
      const r = upsert(cx, o, 'teams', () => {});
      if (r.kind === 'set') {
        db.update('teams', o.id, r.set);
        cx.touch('teams', o.id);
      }
    },
    labels(cx, o) {
      const touchTasks = () => {
        for (const t of db.all('SELECT id, labels FROM tasks WHERE deleted IS NULL')) if (t.labels.includes(o.id)) cx.touch('tasks', t.id);
      };
      const check = name => {
        const same = db.all('SELECT id, name FROM labels WHERE deleted IS NULL').find(l => l.id !== o.id && l.name.toLowerCase() === name.toLowerCase());
        if (same) throw new HttpError(400, `A label called “${same.name}” already exists`);
      };
      const manage = () => isAdmin(cx.u) || deny('Only admins can rename, recolour or delete labels');
      if (o.set && typeof o.set.name === 'string') o = { ...o, set: { ...o.set, name: o.set.name.trim() } };
      if (o.t === 'del') {
        manage();
        softDelete(cx, 'labels', 'id = ?', o.id);
        return touchTasks();
      }
      const r = upsert(cx, o, 'labels', (old, set) => {
        if (old) manage();
        if (cx.u.role === 'Guest') deny("Guests can't create labels");
        check(set.name ?? old.name);
      });
      if (r.kind === 'restored') touchTasks();
      if (r.kind !== 'set') return;
      const ch = changes(r.old, r.set);
      if (!Object.keys(ch).length) return;
      manage();
      if (ch.name) check(ch.name);
      db.update('labels', o.id, ch);
      cx.touch('labels', o.id);
    },
    projects(cx, o) {
      const { u } = cx;
      if (o.t === 'del') {
        if (!live('projects', o.id)) return;
        need(u, o.id, FULL);
        for (const t of db.all('SELECT id FROM tasks WHERE project = ? AND deleted IS NULL', o.id))
          for (const c of ['comments', 'times']) softDelete(cx, c, 'task = ?', t.id);
        for (const c of ['tasks', 'files', 'baselines', 'savedViews', 'pages']) softDelete(cx, c, 'project = ?', o.id);
        softDelete(cx, 'projects', 'id = ?', o.id);
        return;
      }
      const old = live('projects', o.id);
      // The API can send phases without an id. They are matched by name.
      if (Array.isArray(o.set?.phases)) {
        const ids = new Set();
        const withId = m => {
          if (!m || typeof m !== 'object') return m;
          const i = m.id ?? old?.phases.find(x => x.name === m.name && !ids.has(x.id))?.id;
          const out = { ...m, id: i && !ids.has(i) ? i : newId('ms') };
          ids.add(out.id);
          return out;
        };
        o = { ...o, set: { ...o.set, phases: o.set.phases.map(withId) } };
      }
      if (old && Object.keys(o.set || {}).every(k => k === 'fav')) {
        need(u, o.id, VIEW);
        return setFav(cx, o, 'projects');
      }
      const r = upsert(
        cx,
        o,
        'projects',
        prev => {
          if (u.role === 'Guest') deny("Guests can't create projects");
          if (prev && level(u, { ...prev, deleted: null }) < FULL) deny();
        },
        set => {
          const lead = set.lead || u.id;
          const perms = { ...set.perms };
          if (lead !== u.id) perms[u.id] = 'Full access';
          const key = set.key && !db.get('SELECT 1 FROM projects WHERE key = ?', set.key) ? set.key : freeKey(set.name);
          return { key, lead, perms, members: [...new Set([u.id, lead, ...(set.members || [])])] };
        },
      );
      const problem =
        (r.set?.columns && columnsError(r.set.columns)) ||
        (r.set?.fields && fieldsError(r.set.fields)) ||
        (r.set?.phases?.some(m => m.start && m.start > m.end) && 'A phase starts after it ends');
      if (problem) throw new HttpError(400, problem);
      if (r.kind === 'added') {
        checkPeople(...r.row.members);
        cx.log('created project', null, o.id);
      }
      if (r.kind === 'set') {
        const p = r.old;
        const ch = changes(p, r.set);
        delete ch.key; // task keys are built from it
        need(u, o.id, ['members', 'perms', 'access', 'archived', 'lead'].some(k => k in ch) ? FULL : EDIT);
        checkPeople(ch.lead, ...(ch.members || []).filter(m => !p.members.includes(m)));
        if (ch.columns?.some(c => (colsOf(p).find(x => x.id === c.id) || c).status !== c.status))
          throw new HttpError(400, 'The status of a column cannot change. Add another column instead');
        if (ch.fields?.some(f => (p.fields.find(x => x.id === f.id) || f).type !== f.type))
          throw new HttpError(400, 'The type of a field cannot change. Add another field instead');
        if (ch.lead) ch.members = [...new Set([...(ch.members || p.members), ch.lead])];
        db.update('projects', o.id, ch);
        cx.touch('projects', o.id);
        // Tasks whose status no longer has a column take the status of the column they are now in.
        if (ch.columns)
          for (const t of db.all('SELECT id, status, col FROM tasks WHERE project = ? AND deleted IS NULL', o.id)) {
            const { status } = colOf(ch, t);
            if (status === t.status) continue;
            db.update('tasks', t.id, { status, updated: cx.now });
            cx.touch('tasks', t.id);
          }
        if (ch.status) cx.log('changed status of project', null, o.id, 'to ' + PSTAT[ch.status].name);
      }
      setFav(cx, o, 'projects');
    },
    tasks(cx, o) {
      const { u } = cx;
      if (o.t === 'del') {
        const t = live('tasks', o.id);
        if (!t) return;
        need(u, t.project, EDIT);
        for (const c of ['comments', 'times']) softDelete(cx, c, 'task = ?', t.id);
        softDelete(cx, 'tasks', 'id = ?', t.id);
        for (const d of db.all('SELECT id, deps FROM tasks WHERE deleted IS NULL'))
          if (d.deps.includes(t.id)) {
            db.update('tasks', d.id, { deps: d.deps.filter(x => x !== t.id) });
            cx.touch('tasks', d.id);
          }
        return;
      }
      const old = live('tasks', o.id);
      if (old) need(u, old.project, VIEW);
      if (old && Object.keys(o.set || {}).every(k => IGNORED.has(k))) return setFav(cx, o, 'tasks');
      const r = upsert(
        cx,
        o,
        'tasks',
        (prev, set) => {
          if (prev) need(u, prev.project, EDIT);
          if (set.project) need(u, set.project, EDIT);
          useLabels(set);
          const p = live('projects', set.project || prev.project);
          if (p) {
            setCustom(p, prev?.custom || {}, set);
            usePhase(p, set);
          }
          useRels(cx, o.id, prev?.rels || [], set);
          useLags(set, set.deps || prev.deps);
          if (!prev) {
            checkTask(set);
            checkLoop(o.id, set.deps);
            set.status = colOf(p, set).status;
          }
        },
        set => ({
          key: takeKey(need(u, set.project, EDIT).id),
          createdBy: u.id,
          created: cx.now,
          updated: cx.now,
          completedAt: set.status === 'done' ? cx.now : null,
          order: set.order ?? (db.get('SELECT max("order") AS m FROM tasks').m || 0) + 1,
        }),
      );
      if (r.kind === 'added') {
        cx.touch('projects', r.row.project);
        cx.log('created', r.row);
        cx.notify(r.row.assignee, 'assign', 'assigned you', r.row, r.row.due ? `Due ${r.row.due}` : '');
      }
      if (r.kind === 'set') {
        need(u, r.old.project, EDIT);
        useLabels(r.set);
        setTask(cx, r.old, r.set);
      }
      if (r.kind !== 'gone') setFav(cx, o, 'tasks');
    },
    comments(cx, o) {
      const { u } = cx;
      if (o.t === 'del') {
        const c = live('comments', o.id);
        if (!c) return;
        const t = db.row('tasks', c.task);
        need(u, t.project, c.by === u.id ? VIEW : FULL);
        return softDelete(cx, 'comments', 'id = ?', o.id);
      }
      const r = upsert(
        cx,
        o,
        'comments',
        (prev, set) => {
          const t = live('tasks', prev?.task || set.task);
          if (!t) throw new HttpError(404, 'Task not found');
          need(u, t.project, prev && prev.by !== u.id ? EDIT : COMMENT);
          if (prev && ('text' in set || 're' in set)) Object.assign(set, { text: prev.text, re: prev.re, task: prev.task });
        },
        () => ({ by: u.id, at: cx.now, re: {} }),
      );
      if (r.kind === 'added') {
        const t = db.row('tasks', r.row.task);
        cx.log('commented on', t);
        const mentioned = mentionedIn(r.row.text);
        mentioned.forEach(m => cx.notify(m, 'mention', 'mentioned you in', t, r.row.text));
        for (const m of new Set([t.assignee, t.createdBy, ...followers(t)])) if (!mentioned.includes(m)) cx.notify(m, 'comment', 'commented on', t, r.row.text);
      }
      if (r.kind === 'set') {
        const c = r.old;
        need(u, db.row('tasks', c.task).project, COMMENT);
        const ch = {};
        if ('text' in r.set && r.set.text !== c.text) {
          if (c.by !== u.id) deny('You can only edit your own comments');
          ch.text = r.set.text;
          ch.edited = cx.now;
          const before = mentionedIn(c.text);
          const t = db.row('tasks', c.task);
          for (const m of mentionedIn(ch.text)) if (!before.includes(m)) cx.notify(m, 'mention', 'mentioned you in', t, ch.text);
        }
        if (r.set.re) {
          // A reaction only ever adds or removes the caller, whatever the request says about others.
          ch.re = Object.fromEntries(
            EMOJIS.map(e => {
              const others = (c.re[e] || []).filter(x => x !== u.id);
              return [e, r.set.re[e]?.includes(u.id) ? [...others, u.id] : others];
            }).filter(([, l]) => l.length),
          );
        }
        db.update('comments', c.id, ch);
        cx.touch('comments', c.id);
      }
    },
    times(cx, o) {
      const { u } = cx;
      if (o.t === 'del') {
        const e = live('times', o.id);
        if (!e) return;
        need(u, db.row('tasks', e.task).project, e.by === u.id ? VIEW : FULL);
        return softDelete(cx, 'times', 'id = ?', o.id);
      }
      const r = upsert(
        cx,
        o,
        'times',
        (prev, set) => {
          const t = live('tasks', prev?.task || set.task);
          if (!t) throw new HttpError(404, 'Task not found');
          need(u, t.project, EDIT);
          if (prev) for (const k of Object.keys(set)) set[k] = prev[k];
        },
        () => ({ by: u.id, at: cx.now }),
      );
      if (r.kind === 'added') cx.log('logged time on', db.row('tasks', r.row.task), null, fmtMins(r.row.mins));
      if (r.kind === 'set') {
        const ch = changes(r.old, r.set);
        delete ch.task;
        if (!Object.keys(ch).length) return;
        need(u, db.row('tasks', r.old.task).project, EDIT);
        if (r.old.by !== u.id) deny('You can only change your own time entries');
        db.update('times', o.id, ch);
        cx.touch('times', o.id);
      }
    },
    files(cx, o) {
      const { u } = cx;
      const old = db.row('files', o.id);
      if (o.t === 'del' && (!old || old.deleted)) return;
      if (old && !old.deleted) need(u, old.project, EDIT);
      const taskRefs = [old?.task, o.set?.task].filter(Boolean);
      if (o.t === 'del') softDelete(cx, 'files', 'id = ?', o.id);
      else {
        const r = upsert(
          cx,
          o,
          'files',
          (prev, set) => {
            if (prev) {
              need(u, prev.project, EDIT);
              delete set.blob;
            } else {
              need(u, set.project, EDIT);
              // Copying is allowed only from a file the caller can already open.
              const src = db.all('SELECT * FROM files WHERE blob = ? AND deleted IS NULL', set.blob).find(f => level(u, db.row('projects', f.project)) >= VIEW);
              if (!src) throw new HttpError(404, 'File not found');
              set.size = src.size;
              set.bytes = src.bytes;
            }
          },
          () => ({ by: u.id, at: cx.now }),
        );
        if (r.kind === 'set') {
          const ch = changes(r.old, r.set);
          delete ch.blob;
          if (ch.project) need(u, ch.project, EDIT);
          db.update('files', o.id, ch);
          if (ch.project) checkSpace(ch.project);
          cx.touch('files', o.id);
        }
        if (r.kind === 'added') checkSpace(r.row.project);
        const f = db.row('files', o.id);
        if (f?.task && live('tasks', f.task)?.project !== f.project) throw new HttpError(400, 'A file must belong to the same project as its task');
      }
      taskRefs.forEach(t => cx.touch('tasks', t));
    },
    baselines(cx, o) {
      const old = live('baselines', o.id);
      if (old) need(cx.u, old.project, EDIT);
      if (o.t === 'del') return softDelete(cx, 'baselines', 'id = ?', o.id);
      const r = upsert(
        cx,
        o,
        'baselines',
        (prev, set) => {
          need(cx.u, prev?.project || set.project, EDIT);
          if (prev) return delete set.project;
          // shortcut: every baseline is sent whole to everyone in the project. Load them on demand if 20 is too few.
          const { n } = db.get('SELECT count(*) AS n FROM baselines WHERE project = ? AND deleted IS NULL', set.project);
          if (n >= 20) throw new HttpError(400, 'A project can have 20 baselines. Delete one you no longer need');
        },
        set => ({
          by: cx.u.id,
          at: cx.now,
          items: db
            .all('SELECT * FROM tasks WHERE project = ? AND archived = 0 AND deleted IS NULL ORDER BY created', set.project)
            .map(({ id, key, title, status, assignee, start, due }) => ({ id, key, title, status, assignee, start, due })),
        }),
      );
      if (r.kind === 'added') cx.log('saved a baseline of', null, r.row.project, r.row.name);
      if (r.kind === 'set' && r.set.name) {
        db.update('baselines', o.id, { name: r.set.name });
        cx.touch('baselines', o.id);
      }
    },
    savedViews(cx, o) {
      const old = live('savedViews', o.id);
      if (old) need(cx.u, old.project, EDIT);
      if (o.t === 'del') return softDelete(cx, 'savedViews', 'id = ?', o.id);
      const r = upsert(cx, o, 'savedViews', (prev, set) => need(cx.u, set.project || prev.project, EDIT));
      if (r.kind === 'set') {
        delete r.set.project;
        db.update('savedViews', o.id, r.set);
        cx.touch('savedViews', o.id);
      }
    },
    pages(cx, o) {
      const old = live('pages', o.id);
      if (old) need(cx.u, old.project, EDIT);
      if (o.t === 'del') return softDelete(cx, 'pages', 'id = ?', o.id);
      const r = upsert(
        cx,
        o,
        'pages',
        (prev, set) => {
          for (const p of new Set([prev?.project, set.project])) if (p) need(cx.u, p, EDIT);
        },
        () => ({ by: cx.u.id, at: cx.now, updated: cx.now }),
      );
      if (r.kind === 'added') cx.log('created page', null, r.row.project, `“${r.row.title}”`);
      if (r.kind !== 'set') return;
      const ch = changes(r.old, r.set);
      delete ch.project;
      if (!Object.keys(ch).length) return;
      db.update('pages', o.id, { ...ch, updated: cx.now });
      cx.touch('pages', o.id);
      if (ch.title) cx.log('renamed page', null, old.project, `to “${ch.title}”`);
    },
    notifs(cx, o) {
      const n = db.row('notifs', o.id);
      if (o.t !== 'set' || n?.user !== cx.u.id) return;
      db.update('notifs', o.id, clean('notifs', o.set));
    },
  };

  /* ---------- storage ---------- */
  const limits = () => ({ ...LIMITS, ...db.get('SELECT limits FROM ws').limits });
  /* Bytes in use, by the whole workspace or one project. Copies of a file share its bytes. */
  const used = project =>
    db.get(
      `SELECT coalesce(sum(bytes), 0) AS n FROM (SELECT DISTINCT blob, bytes FROM files WHERE deleted IS NULL ${project ? 'AND project = ?' : ''})`,
      ...(project ? [project] : []),
    ).n;
  /* Fails when `more` bytes don't fit in the project or the workspace. */
  function checkSpace(project, more = 0) {
    const max = limits();
    if (max.project && used(project) + more > max.project * MB) throw new HttpError(413, `This project is out of storage: its limit is ${fmtMb(max.project)}`);
    if (more && max.total && used() + more > max.total * MB) throw new HttpError(413, `The workspace is out of storage: its limit is ${fmtMb(max.total)}`);
  }
  /* Says whether an upload may start, before any of it is read. Returns the most bytes the file may have. */
  function checkUpload(u, { project, task, name, type, folder = '' }, bytes = 0) {
    const set = clean('files', { project, task: task || null, name, type, folder });
    need(u, project, EDIT);
    if (set.task && live('tasks', set.task)?.project !== project) throw new HttpError(404, 'Task not found');
    checkSpace(project, Math.max(bytes, 1));
    const max = limits().file || MAX_FILE;
    if (bytes > max * MB) throw new HttpError(413, `Too large: the limit is ${fmtMb(max)} per file`);
    return { set, max: max * MB };
  }
  /* Adds an uploaded file whose bytes are already at db.filePath(blob). */
  function upload(u, q, { blob, bytes, size }) {
    return db.tx(() => {
      const { set } = checkUpload(u, q, bytes);
      const { project } = set;
      const f = { id: newId('f'), ...set, blob, size, bytes, by: u.id, at: Date.now() };
      db.run("INSERT INTO blobs (id, data) VALUES (?, x'')", blob);
      db.insert('files', f);
      db.insert('activity', { id: newId('a'), by: u.id, verb: 'added a file to', task: set.task, project, at: f.at, extra: f.name });
      db.run('UPDATE ws SET v = v + 1');
      return { v: version(), touched: [{ c: 'files', id: f.id }, ...(set.task ? [{ c: 'tasks', id: set.task }] : [])], id: f.id };
    });
  }
  function download(u, fileId) {
    const f = live('files', fileId);
    if (!f || level(u, live('projects', f.project)) < VIEW) throw new HttpError(404, 'File not found');
    const { data } = db.get('SELECT data FROM blobs WHERE id = ?', f.blob);
    if (data.length || !f.bytes) return { name: f.name, data: Buffer.from(data) };
    return { name: f.name, path: db.filePath(f.blob), bytes: f.bytes };
  }

  function removeMember(u, memberId) {
    if (!isAdmin(u)) deny('Only admins can remove members');
    const m = db.row('members', memberId);
    if (!m || m.status === 'removed') throw new HttpError(404, 'Member not found');
    if (m.role === 'Owner' || m.id === u.id) deny("The owner can't be removed, and you can't remove yourself");
    db.tx(() => {
      // The row stays so old comments and activity keep their author; the address is freed for a later invite.
      db.update('members', m.id, {
        status: 'removed',
        pw: null,
        totp: null,
        recovery: [],
        webhook: null,
        calendar: null,
        email: `removed:${m.id}`,
        team: '',
        settings: {},
      });
      for (const t of ['sessions', 'api_keys', 'tokens', 'favs', 'follows', 'notifs']) db.run(`DELETE FROM ${t} WHERE user = ?`, m.id);
      db.run('UPDATE tasks SET assignee = NULL WHERE assignee = ?', m.id);
      for (const t of db.all('SELECT id, subtasks FROM tasks'))
        if (t.subtasks.some(s => s.assignee === m.id))
          db.update('tasks', t.id, { subtasks: t.subtasks.map(s => (s.assignee === m.id ? { ...s, assignee: null } : s)) });
      for (const p of db.all('SELECT * FROM projects')) {
        if (!p.members.includes(m.id) && p.lead !== m.id) continue;
        const members = p.members.filter(x => x !== m.id);
        const perms = { ...p.perms };
        delete perms[m.id];
        // A project never loses its last manager: whoever removes the lead takes over.
        db.update('projects', p.id, p.lead === m.id ? { members: [...new Set([...members, u.id])], perms, lead: u.id } : { members, perms });
      }
      db.run('UPDATE ws SET v = v + 1');
    });
  }

  /* ---------- reads ---------- */
  const minutes = at => (at ? Math.round((Date.now() - at) / 6e4) : null);
  /* Reading the tasks is most of the work, so everyone who refreshes after a change shares one read. */
  let read = {};
  function liveTasks() {
    const v = version();
    if (read.v !== v) read = { v, tasks: db.all('SELECT * FROM tasks WHERE deleted IS NULL ORDER BY created') };
    return read.tasks;
  }
  /* Everything `u` may see, in the shape the app keeps in memory.
     shortcut: builds the whole workspace each time, about 0.1 s at 5,000 tasks; changes.js sends only what differs. Log changed rows when that gets slow. */
  function state(u) {
    const me = db.row('members', u.id);
    const favs = new Set(db.all('SELECT item FROM favs WHERE user = ?', u.id).map(f => f.item));
    const follows = new Set(db.all('SELECT item FROM follows WHERE user = ?', u.id).map(f => f.item));
    const allTasks = liveTasks();
    const lastBy = {};
    for (const t of allTasks) lastBy[t.project] = Math.max(lastBy[t.project] || 0, t.updated);
    const drop = ({ deleted, ...r }) => r;
    const projects = db
      .all('SELECT * FROM projects WHERE deleted IS NULL ORDER BY rowid')
      .filter(p => level(u, p) >= VIEW)
      .map(p => ({ ...drop(p), private: p.access === 'private', fav: favs.has(p.id), last: minutes(lastBy[p.id]) ?? 0 }));
    const seen = new Set(projects.map(p => p.id));
    const taskIds = new Set(allTasks.filter(t => seen.has(t.project)).map(t => t.id));
    const files = db
      .all('SELECT * FROM files WHERE deleted IS NULL ORDER BY at DESC')
      .filter(f => seen.has(f.project))
      .map(f => ({ ...drop(f), task: taskIds.has(f.task) ? f.task : null }));
    const filesOf = Object.groupBy(
      files.filter(f => f.task),
      f => f.task,
    );
    const order = me.settings.projOrder || [];
    const labels = db.all('SELECT * FROM labels WHERE deleted IS NULL ORDER BY rowid').map(drop);
    const liveLabels = new Set(labels.map(l => l.id));
    return {
      v: version(),
      me: u.id,
      ws: { ...db.get('SELECT name, c, holidays FROM ws'), limits: limits(), used: used() },
      members: db
        .all("SELECT id, name, email, role, team, title, c, status, tz, seen, totp FROM members WHERE status <> 'removed' ORDER BY rowid")
        .map(({ seen: s, totp, ...m }) => ({ ...m, last: minutes(s), ...(isAdmin(me) && { totp: !!totp }) })),
      former: db.all("SELECT id, name, c FROM members WHERE status = 'removed'"), // so old comments keep a name
      teams: db.all('SELECT * FROM teams WHERE deleted IS NULL ORDER BY rowid').map(drop),
      labels,
      projects,
      tasks: allTasks
        .filter(t => taskIds.has(t.id))
        .map(({ reminded, ...t }) => ({
          ...drop(t),
          labels: t.labels.filter(l => liveLabels.has(l)),
          fav: favs.has(t.id),
          follow: follows.has(t.id),
          attachments: filesOf[t.id] || [],
        })),
      comments: db
        .all('SELECT * FROM comments WHERE deleted IS NULL ORDER BY at')
        .filter(c => taskIds.has(c.task))
        .map(drop),
      times: db
        .all('SELECT * FROM times WHERE deleted IS NULL ORDER BY date, at')
        .filter(e => taskIds.has(e.task))
        .map(drop),
      files,
      baselines: db
        .all('SELECT * FROM baselines WHERE deleted IS NULL ORDER BY at DESC')
        .filter(b => seen.has(b.project))
        .map(drop),
      savedViews: db
        .all('SELECT * FROM savedViews WHERE deleted IS NULL ORDER BY rowid')
        .filter(s => seen.has(s.project))
        .map(drop),
      pages: db
        .all('SELECT * FROM pages WHERE deleted IS NULL ORDER BY at')
        .filter(s => seen.has(s.project))
        .map(drop),
      activity: db.all('SELECT * FROM activity ORDER BY at DESC, rowid DESC LIMIT 2000').filter(a => seen.has(a.project) && (!a.task || taskIds.has(a.task))),
      notifs: db
        .all('SELECT * FROM notifs WHERE user = ? ORDER BY at DESC LIMIT 500', u.id)
        .filter(n => taskIds.has(n.task))
        .map(({ user, ...n }) => n),
      user: {
        prefs: me.settings.prefs || {},
        views: me.settings.views || {},
        collapsed: !!me.settings.collapsed,
        recentSearches: me.settings.recentSearches || [],
        notifPrefs: me.settings.notifPrefs || {},
        projOrder: [...projects.map(p => p.id).filter(i => !order.includes(i)), ...order.filter(i => seen.has(i))],
      },
    };
  }

  /* First account: creates the workspace and its owner. */
  function setup({ name, email, pw, workspace }) {
    const set = clean('members', { name, title: 'Owner', c: '#5A67D8' });
    db.tx(() => {
      if (db.get('SELECT 1 FROM members')) throw new HttpError(409, 'This workspace is already set up. Sign in instead.');
      db.insert('ws', { id: 1, name: workspace || 'My workspace', c: '#5A67D8' });
      TEAMS_SEED.forEach(t => db.insert('teams', t));
      db.insert('members', { id: newId('m'), ...set, email, role: 'Owner', team: 'product', status: 'active', pw });
    });
    return db.get('SELECT * FROM members WHERE email = ?', email);
  }
  /* Creates or refreshes an invited member. Returns the row; the caller makes the link. */
  function invite(u, { email, role, team }) {
    if (!isAdmin(u)) deny('Only admins can invite people');
    const old = db.get('SELECT * FROM members WHERE email = ?', email);
    if (old && old.status !== 'invited') throw new HttpError(409, `${email} is already a member`);
    if (old) return old;
    const name =
      email
        .split('@')[0]
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/(^|\s)\S/g, c => c.toUpperCase()) || 'New member';
    const set = clean('members', { name: name.slice(0, 80), role, title: role, team: team || '', c: '#6B7280' });
    if (set.team && !live('teams', set.team)) throw new HttpError(400, 'Team not found');
    const m = { id: newId('m'), ...set, email, status: 'invited' };
    db.tx(() => {
      db.insert('members', m);
      db.run('UPDATE ws SET v = v + 1');
    });
    return db.row('members', m.id);
  }

  const canView = (u, project) => level(u, db.row('projects', project)) >= VIEW;
  return { apply, canView, state, version, checkUpload, upload, download, removeMember, setup, invite, isAdmin, remind, calendarOf, linkPr };
}
