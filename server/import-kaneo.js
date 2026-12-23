/* Copies projects, tasks, labels and comments from Kaneo. Only reads from Kaneo.
   KANEO_URL=… KANEO_API_KEY=… node server/import-kaneo.js [--apply]   (see the README) */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PCOLORS, STATUSES } from '../src/core/constants.js';
import { toHtml } from './api.js';
import { openDb } from './db.js';
import { DEFAULTS, clean } from './domain.js';

const COLUMNS = {
  backlog: ['planned', 'backlog', 'icebox', 'later', 'ideas'],
  todo: ['todo', 'open', 'new', 'ready', 'next', 'upnext'],
  progress: ['inprogress', 'progress', 'doing', 'active', 'started', 'wip'],
  review: ['inreview', 'review', 'testing', 'qa', 'verify'],
  done: ['done', 'complete', 'completed', 'closed'],
};
const PRIORITY = { 'no-priority': 'none', low: 'low', medium: 'medium', high: 'high', urgent: 'urgent' };
const REPEAT = { 'daily 1': 'Daily', 'weekly 1': 'Weekly', 'weekly 2': 'Every 2 weeks', 'monthly 1': 'Monthly' };
const NAMED = {
  gray: 'gray',
  'dark-gray': 'gray',
  purple: 'violet',
  teal: 'teal',
  green: 'green',
  yellow: 'amber',
  orange: 'orange',
  pink: 'rose',
  red: 'red',
};
const HUES = { red: 5, orange: 22, amber: 37, green: 149, teal: 177, blue: 215, violet: 259, rose: 337 };

/* The label colour closest to a Kaneo colour name or hex value. */
export function labelColor(c) {
  const v = String(c || '').toLowerCase();
  if (NAMED[v]) return NAMED[v];
  if (!/^#[0-9a-f]{6}/.test(v)) return 'gray';
  const [r, g, b] = [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d < 0.18) return 'gray';
  const hue = 60 * (max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  const far = h => Math.abs(((hue - h + 540) % 360) - 180);
  return Object.keys(HUES).reduce((a, k) => (far(HUES[k]) < far(HUES[a]) ? k : a));
}
const norm = s =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

function client(url, key) {
  const base = url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(dashboard|auth|api)(\/.*)?$/, '');
  return async function get(p, optional) {
    for (let n = 0; ; n++) {
      const res = await fetch(base + '/api' + p, {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(30000),
      }).catch(e => {
        throw new Error(`Can't reach Kaneo at ${base}: ${e.cause?.message || e.message}`);
      });
      if (res.status === 429 && n < 5) {
        await new Promise(r => setTimeout(r, Math.min(+res.headers.get('retry-after') || 2 ** n, 60) * 1000));
        continue;
      }
      if (optional && [403, 404].includes(res.status)) return null;
      if (res.status === 401) throw new Error('Kaneo refused the API key');
      if (!res.ok) throw new Error(`Kaneo answered ${res.status} for ${p.split('?')[0]}`);
      return res.json().catch(() => {
        throw new Error(`${base} did not answer like Kaneo. Use the address of its API.`);
      });
    }
  };
}
async function each(items, fn) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (queue.length) await fn(queue.shift());
    }),
  );
}

/* Everything is read before anything is written, so a failed download changes nothing. */
async function read(get, only) {
  const e = encodeURIComponent;
  const all = await get('/workspace');
  const workspaces = all.filter(w => !only || w.id === only || w.name.toLowerCase() === only.toLowerCase());
  if (!workspaces.length) throw new Error(`No Kaneo workspace called “${only}”. This key can open: ${all.map(w => w.name).join(', ') || 'none'}`);
  for (const w of workspaces) {
    w.members = (await get(`/workspace/${e(w.id)}/members`, true)) || [];
    w.labels = (await get(`/label/workspace/${e(w.id)}`, true)) || [];
    w.projects = await get(`/project?workspaceId=${e(w.id)}&includeArchived=true`);
    for (const p of w.projects) {
      const tasks = new Map();
      p.columns = new Map();
      for (let page = 1, pages = 1; page <= pages; page++)
        for (let rel = 1, rels = 1; rel <= rels; rel++) {
          const r = await get(`/task/tasks/${e(p.id)}?page=${page}&limit=100&sortBy=position&sortOrder=asc&relatedPage=${rel}`);
          pages = r.pagination?.totalPages || 1;
          rels = r.pagination?.relatedTotalPages || 1;
          for (const c of r.data.columns) p.columns.set(c.slug || c.id, c);
          for (const t of [...r.data.columns.flatMap(c => c.tasks), ...r.data.plannedTasks, ...r.data.archivedTasks]) {
            const seen = tasks.get(t.id);
            if (seen) seen.labels.push(...t.labels);
            else tasks.set(t.id, t);
          }
        }
      p.tasks = [...tasks.values()];
      if (p.description == null) p.description = (await get(`/project/${e(p.id)}`)).description;
      p.relations = await get(`/task-relation/project/${e(p.id)}`, true);
      p.fields = (await get(`/custom-field/project/${e(p.id)}`, true)) || [];
      await each(p.tasks, async t => {
        if (t.descriptionDeferred) t.description = (await get(`/task/${e(t.id)}`)).description;
        t.comments = await get(`/comment/${e(t.id)}`, true);
      });
    }
  }
  return workspaces;
}

/* Ids are made from Kaneo's, which is what makes a second run skip what is already here.
   shortcut: something deleted in Slate over a day ago is gone for good, so a later run brings it back. */
const kid = i => 'k_' + i;

export async function importKaneo({ db, url, key, apply = false, workspace, map = {}, tz }) {
  const owner = db.get("SELECT id FROM members WHERE role = 'Owner'");
  if (!owner) throw new Error('Set up Slate first: start it once and create the owner account');
  for (const s of Object.values(map))
    if (!STATUSES.some(x => x.id === s)) throw new Error(`Unknown status ${s}. Use one of: ${STATUSES.map(x => x.id).join(', ')}`);
  const mapped = Object.fromEntries(Object.entries(map).map(([k, v]) => [norm(k), v]));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const date = v => (v ? day.format(new Date(v)) : null);

  const workspaces = await read(client(url, key), workspace);
  const made = { projects: 0, tasks: 0, labels: 0, comments: 0 };
  const kept = { projects: 0, tasks: 0, comments: 0 };
  const notes = new Map();
  const unmatched = new Set();
  const note = (text, what) => notes.set(text, [...(notes.get(text) || []), what].filter(Boolean));
  const cut = (v, max, what) => {
    if (v.length <= max) return v;
    note(`Text longer than ${max} characters was cut`, what);
    return v.slice(0, max);
  };

  const now = Date.now();
  const has = (table, id) => !!db.get(`SELECT 1 FROM ${table} WHERE id = ?`, id);
  const live = (table, id) => !!db.get(`SELECT 1 FROM ${table} WHERE id = ? AND deleted IS NULL`, id);

  function labelFor(name, color, source) {
    name = cut(name.trim(), 40, `label ${name}`);
    const same = db.all('SELECT id, name FROM labels WHERE deleted IS NULL').find(l => l.name.toLowerCase() === name.toLowerCase());
    if (same) return same.id;
    const id = kid(source);
    if (!has('labels', id)) {
      db.insert('labels', { id, ...clean('labels', { name, color: labelColor(color) }) });
      made.labels++;
    }
    return id;
  }
  function projectKey(slug) {
    const k = slug
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .replace(/^[0-9]+/, '')
      .slice(0, 8);
    const taken = x => db.get('SELECT 1 FROM projects WHERE key = ?', x);
    let out = k || 'PRJ';
    for (let n = 2; taken(out); n++) out = (k || 'PRJ') + n;
    if (out !== slug) note('Projects got a different key', `${slug} → ${out}`);
    return out;
  }

  function write() {
    const relations = [];
    const added = new Set();
    let order = db.get('SELECT max("order") AS m FROM tasks').m || 0;
    let color = db.get('SELECT count(*) AS n FROM projects').n;
    for (const w of workspaces) {
      const people = new Map();
      for (const m of w.members) {
        const mine = db.get("SELECT id FROM members WHERE email = ? AND status IN ('active', 'invited')", m.email);
        if (mine) people.set(m.id, mine.id);
        else note('People without a Slate account; their tasks are unassigned. Invite them first to keep assignments', `${m.name} <${m.email}>`);
      }
      // Kaneo lists one row per tagged task; the ones without a task are the definitions.
      const names = new Map();
      for (const l of [...w.labels].sort((a, b) => !!a.taskId - !!b.taskId)) {
        const n = l.name.trim().toLowerCase();
        if (!names.has(n)) names.set(n, labelFor(l.name, l.color, l.id));
      }
      for (const p of w.projects) {
        const pid = kid(p.id);
        if (live('projects', pid)) kept.projects++;
        else if (has('projects', pid)) {
          note('Projects deleted in Slate were skipped', p.name);
          continue;
        } else {
          db.insert('projects', {
            id: pid,
            ...DEFAULTS.projects,
            ...clean('projects', {
              name: cut(p.name, 120, p.name),
              desc: cut(p.description || '', 5000, p.name),
              status: p.archivedAt ? 'complete' : 'active',
              color: Object.keys(PCOLORS)[color++ % Object.keys(PCOLORS).length],
              lead: owner.id,
              members: [...new Set([owner.id, ...people.values()])],
              // Same audience as in Kaneo: only the people of that workspace.
              access: 'private',
              archived: !!p.archivedAt,
              archivedAt: p.archivedAt ? Date.parse(p.archivedAt) : null,
            }),
            key: projectKey(p.slug),
            seq: p.lastTaskNumber || 0,
          });
          made.projects++;
        }
        const row = db.row('projects', pid);
        let { seq } = row;
        if (p.fields.length) note('Custom fields are not imported', `${p.name}: ${p.fields.map(f => f.name).join(', ')}`);
        if (p.relations) relations.push(...p.relations);
        else note('Links between tasks could not be read', p.name);

        for (const t of p.tasks) {
          const id = kid(t.id);
          const label = `${p.slug}-${t.number}`;
          if (has('tasks', id)) kept.tasks++;
          else {
            const col = p.columns.get(t.status);
            const words = [t.status, col?.name || ''].map(norm);
            const archived = t.status === 'archived';
            let status =
              words.map(x => mapped[x]).find(Boolean) ||
              (archived || col?.isFinal ? 'done' : Object.keys(COLUMNS).find(s => words.some(x => COLUMNS[s].includes(x))));
            const labels = t.labels.map(l => names.get(l.name.trim().toLowerCase()) || labelFor(l.name, l.color, l.id));
            if (archived) note('Archived tasks do not say which column they were in; they become Done and archived', label);
            if (!status) {
              status = 'todo';
              unmatched.add(col?.name || t.status);
              labels.push(labelFor(col?.name || t.status, 'gray', col?.columnId || t.status));
              note(`Column “${col?.name || t.status}” has no match: its tasks go to To Do with a label of that name`, label);
            }
            const assignee = people.get(t.userId) || null;
            const due = date(t.dueDate);
            let start = date(t.startDate);
            if (start && due && start > due) {
              note('Start dates after the due date were left out', label);
              start = null;
            }
            const rule = t.recurrence;
            const recur = (rule && !rule.weekdays && REPEAT[`${rule.frequency} ${rule.interval}`]) || null;
            if (rule && !recur) note('Repeat rules Slate does not have were left out', label);
            if (/!\[[^\]]*\]\(|<img/i.test(t.description || '')) note('Images in descriptions stay in Kaneo', label);
            const number =
              t.number > 0 && !db.get('SELECT 1 FROM tasks WHERE key = ?', `${row.key}-${t.number}`)
                ? t.number
                : Math.max(seq, ...p.tasks.map(x => x.number || 0)) + 1;
            seq = Math.max(seq, number);
            const created = Date.parse(t.createdAt) || now;
            db.insert('tasks', {
              id,
              ...DEFAULTS.tasks,
              ...clean('tasks', {
                title: cut(t.title.trim() || 'Untitled', 500, label),
                desc: toHtml(cut(t.description || '', 40000, label)).replace(/https?:\/\/(?:[^\s<&]|&#38;)+/g, u => `<a href="${u}">${u}</a>`),
                status,
                priority: PRIORITY[t.priority] || 'none',
                assignee,
                start,
                due,
                recur,
                labels: [...new Set(labels)].filter(l => live('labels', l)),
                order: ++order,
                archived,
                archivedAt: archived ? now : null,
              }),
              project: pid,
              key: `${row.key}-${number}`,
              createdBy: owner.id,
              created,
              updated: created,
              completedAt: null, // Kaneo does not say when
            });
            made.tasks++;
            added.add(id);
          }
          if (!t.comments) note('Comments could not be read', label);
          if (!live('tasks', id)) continue;
          for (const c of t.comments || []) {
            if (has('comments', kid(c.id))) {
              kept.comments++;
              continue;
            }
            if (!c.content?.trim()) continue;
            const by = people.get(c.userId);
            if (!by) note('Comments by people without a Slate account are under your name, starting with theirs', label);
            db.insert('comments', {
              id: kid(c.id),
              ...DEFAULTS.comments,
              ...clean('comments', { task: id, text: cut(by ? c.content : `${c.user?.name || 'Someone'} wrote in Kaneo:\n${c.content}`, 10000, label) }),
              by: by || owner.id,
              at: Date.parse(c.createdAt) || now,
            });
            made.comments++;
          }
        }
        db.update('projects', pid, { seq });
      }
    }
    // Both ends can be in different projects, so links come last. Only new tasks change.
    const done = new Set();
    for (const r of relations) {
      if (done.has(r.id)) continue;
      done.add(r.id);
      const [from, to] = [kid(r.sourceTaskId), kid(r.targetTaskId)];
      const [waits, first] = r.relationType === 'blocks' ? [to, from] : [from, to];
      if (!added.has(waits) || !live('tasks', first)) continue;
      const t = db.row('tasks', waits);
      if (!['blocks', 'subtask'].includes(r.relationType)) {
        note('“Related” links are not imported', t.key);
        continue;
      }
      if (r.relationType === 'subtask') note('Subtasks become tasks of their own; the parent is blocked by them', t.key);
      if (!t.deps.includes(first)) db.update('tasks', waits, { deps: [...t.deps, first] });
    }
    if (Object.values(made).some(Boolean)) db.run('UPDATE ws SET v = v + 1'); // a running server's pages pick it up
  }

  // A dry run does the real work and takes it back, so its report cannot differ from the import.
  const undo = new Error('dry run');
  try {
    db.tx(() => {
      write();
      if (!apply) throw undo;
    });
  } catch (e) {
    if (e !== undo) throw e;
  }
  return { made, kept, notes, unmatched: [...unmatched] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    const { values: o } = parseArgs({
      options: { apply: { type: 'boolean' }, workspace: { type: 'string' }, map: { type: 'string', multiple: true }, tz: { type: 'string' } },
    });
    const { KANEO_URL, KANEO_API_KEY, DATA_DIR = 'data' } = process.env;
    if (!KANEO_URL || !KANEO_API_KEY) throw new Error('Set KANEO_URL and KANEO_API_KEY');
    if (!fs.existsSync(path.join(DATA_DIR, 'slate.db'))) throw new Error(`No Slate database in ${path.resolve(DATA_DIR)}. Start Slate once, or set DATA_DIR`);
    const map = Object.fromEntries((o.map || []).map(m => [m.slice(0, m.lastIndexOf('=')), m.slice(m.lastIndexOf('=') + 1)]));
    const db = openDb(path.resolve(DATA_DIR));
    const { made, kept, notes, unmatched } = await importKaneo({
      db,
      url: KANEO_URL,
      key: KANEO_API_KEY,
      apply: o.apply,
      workspace: o.workspace,
      map,
      tz: o.tz,
    });
    db.close();
    const list = x => Object.entries(x).map(([k, n]) => `${n} ${k}`).join(', '); // prettier-ignore
    console.log(`${o.apply ? 'Imported' : 'Would import'}: ${list(made)}\nAlready here: ${list(kept)}`);
    for (const [text, items] of notes)
      console.log(`\n${text} (${items.length}):\n  ${items.slice(0, 10).join('\n  ')}${items.length > 10 ? `\n  and ${items.length - 10} more` : ''}`);
    if (unmatched.length) console.log(`\nTo send a column somewhere else, add for example: --map "${unmatched[0]}=review"`);
    if (!o.apply) console.log('\nNothing was saved. Run it again with --apply to import.');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
