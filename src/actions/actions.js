/* =====================================================================
   ACTIONS · INPUT HANDLERS · DRAG & DROP · KEYBOARD · INIT
   ===================================================================== */
import { $, $$, TODAY, addD, dOff, diffD, esc, fmtDate, iso, parse, plainText, uid } from '../core/utils.js';
import { MAX_LAG, PR, PSTAT, colOf, colsOf, fmtMins, isDate, nextDue, parseEstimate, parseMins } from '../core/constants.js';
import {
  D,
  S,
  allTasks,
  canSee,
  colPatch,
  commentsOf,
  me,
  mem,
  phaseStart,
  proj,
  projectFromKey,
  save,
  stepsOf,
  task,
  tasksOf,
  visibleProjects,
} from '../core/store.js';
import { api, flush, load, poll, restore, signOut, snapshot, startPolling } from '../core/sync.js';
import { fileType, fsize } from '../ui/helpers.js';
import { effectiveDark } from '../core/theme.js';
import { mutate, toast } from '../ui/toast.js';
import { ROUTE_NAMES, autosize, focusKey, fxSet, go, render } from '../shell/render.js';
import { projectFilterKey, viewOf } from '../shell/view-engine.js';
import { tlOf } from '../views/timeline.js';
import { TEMPLATES, closeModal, openModal } from '../overlays/modals.js';
import { closePop, openPop, selProject, tgt } from '../overlays/popovers.js';
import { strengthMeter } from '../pages/settings.js';
import { handleFiles } from '../features/uploads.js';

export const A = {},
  IN = {},
  KEY = {},
  DBL = {},
  BLUR = {};

/* ---------- task mutations ---------- */
/* A provisional number: the server assigns the real one and it replaces this within moments. */
export function nextKey(p) {
  p.seq = (p.seq || 0) + 1;
  return p.key + '-' + p.seq;
}
export function createTask(f) {
  const p = proj(f.project);
  const t = Object.assign(
    {
      project: p.id,
      title: 'Untitled',
      status: 'todo',
      col: null,
      assignee: null,
      priority: 'none',
      due: null,
      start: null,
      labels: [],
      subtasks: [],
      attachments: [],
      deps: [],
      lags: {},
      rels: [],
      phase: null,
      desc: '',
      estimate: null,
      created: Date.now(),
      updated: Date.now(),
      order: f.order ?? D().tasks.reduce((max, t) => Math.max(max, t.order), 0) + 1,
      fav: false,
      recur: null,
      custom: {},
      auto: false,
    },
    f,
    { project: p.id },
  );
  t.status = colOf(p, t).status;
  t.id = f.id || uid('t');
  t.key = f.key || nextKey(p);
  D().tasks.push(t);
  fxSet({ added: t.id });
  return t;
}
/* Offers to complete a task whose last open subtask or child task was just finished. */
function suggestDone(t) {
  const { done, total } = stepsOf(t);
  if (!total || done < total || t.status === 'done' || t.archived) return;
  // After the change is shown, and only if the same change did not complete it too.
  setTimeout(() => {
    if (t.status === 'done') return;
    toast(`Everything in “${t.title}” is done`, {
      kind: 'info',
      ms: 8000,
      action: 'Complete it',
      onAction: () => task(t.id) && task(t.id).status !== 'done' && A.toggleDone({ dataset: { id: t.id } }),
    });
  }, 0);
}
export function applyPatch(t, patch) {
  const msgs = [];
  if (patch.status || patch.project) patch = { ...patch, status: colOf(proj(patch.project || t.project), { ...t, ...patch }).status };
  for (const k of Object.keys(patch)) {
    const old = t[k],
      nv = patch[k];
    if (JSON.stringify(old) === JSON.stringify(nv)) continue;
    t[k] = nv;
    if (k === 'status' && nv === 'done') {
      t.completedAt = Date.now();
      t.prevStatus = old;
      fxSet({ done: t.id });
      // The server creates the next occurrence, so it also happens for changes made through the API.
      if (t.recur && t.due) msgs.push(`Next “${t.title}” scheduled for ${fmtDate(nextDue(t.due, t.recur))}`);
    } else if (k === 'project') t.key = nextKey(proj(nv));
    t.updated = Date.now();
    if (k === 'status' && nv === 'done') for (const r of t.rels) if (r.type === 'part' && task(r.task)) suggestDone(task(r.task));
  }
  return msgs;
}
export function updateTask(id, patch) {
  if (id === '__form') {
    Object.assign(S.ui.form, patch);
    render();
    return;
  }
  const t = task(id);
  if (!t) return;
  let msgs = [];
  // Otherwise the server would move it straight back.
  if ('start' in patch && patch.start !== t.start && t.auto) {
    patch = { ...patch, auto: false };
    toast(`“${t.title}” is now scheduled by hand`, { kind: 'info' });
  }
  if (
    mutate(() => {
      msgs = applyPatch(t, patch);
    })
  )
    msgs.forEach(m => toast(m, { kind: 'info' }));
}
export function setField(id, field, v) {
  const { [field]: _old, ...rest } = task(id).custom;
  updateTask(id, { custom: v === null ? rest : { ...rest, [field]: v } });
}
/* Moves a phase by whole days, with its open tasks. An automatic task keeps following its blockers. */
export function movePhase(p, id, days) {
  const f = p.phases.find(x => x.id === id);
  const by = d => d && iso(addD(parse(d), days));
  const ts = tasksOf(p.id).filter(t => t.phase === id && t.status !== 'done' && (t.start || t.due) && !(t.auto && t.deps.some(d => task(d)?.due)));
  const snap = snapshot();
  mutate(() => {
    p.phases = p.phases.map(x => (x === f ? { ...f, start: by(f.start), end: by(f.end) } : x));
    ts.forEach(t => applyPatch(t, { start: by(t.start), due: by(t.due) }));
  });
  const n = Math.abs(days);
  toast(
    `Moved “${f.name}”${ts.length ? ` and ${ts.length} task${ts.length > 1 ? 's' : ''}` : ''} ${n} day${n > 1 ? 's' : ''} ${days > 0 ? 'later' : 'earlier'}`,
    {
      action: 'Undo',
      onAction: () => restore(snap),
    },
  );
}
export function confirmDlg(o) {
  S.ui.confirmText = '';
  openModal({ type: 'confirm', ...o });
}
export { restore, snapshot };
export async function copy(text, msg = 'Link copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    toast("Copy isn't available here — " + text, { kind: 'info', ms: 6000 });
  }
}
/* Shows a busy button while `fn` talks to the server. Returns true if it succeeded; otherwise says what went wrong. */
export async function busy(id, fn) {
  const b = document.getElementById(id);
  if (b?.classList.contains('is-loading')) return false;
  b?.classList.add('is-loading');
  b?.setAttribute('aria-busy', 'true');
  try {
    await fn();
    return true;
  } catch (e) {
    toast(e.message, { kind: 'err', ms: 6000 });
    return false;
  } finally {
    const now = document.getElementById(id);
    now?.classList.remove('is-loading');
    now?.removeAttribute('aria-busy');
  }
}
export function curProjectId() {
  if (S.ui.route === 'project') return S.ui.params.id;
  return null;
}

/* ---------- navigation ---------- */
A.go = el => {
  const r = el.dataset.r;
  const p = {};
  if (el.dataset.id) p.id = el.dataset.id;
  if (el.dataset.tab) p.tab = el.dataset.tab;
  else if (r === 'project') p.tab = S.prefs.defaultTab || 'board';
  if (el.dataset.sec) p.sec = el.dataset.sec;
  S.ui.palette = null;
  const tabOnly = r === 'project' && S.ui.route === 'project' && S.ui.params.id === p.id;
  go(r, p, { tab: tabOnly });
};
A.back = () => (history.state ? history.back() : go('home'));
A.reload = () => render();
A.openProject = el => go('project', { id: el.dataset.id, tab: S.prefs.defaultTab || 'board' });
A.set = el => {
  const k = el.dataset.k;
  let v = el.dataset.v;
  if (/Tab$|Cat$|Mode$|View$/.test(k)) fxSet({ tabs: true });
  if (k === 'inboxSel' && !v) v = null;
  S.ui[k] = v;
  if (k === 'membersTab' || k === 'searchCat') S.ui.pop = null;
  render();
};
A.toggleSide = () => {
  S.ui.collapsed = !S.ui.collapsed;
  save();
  render();
};
A.openMnav = () => {
  S.ui.mnav = true;
  render();
};
A.closeMnav = () => {
  S.ui.mnav = false;
  render();
};
A.toggleExpand = el => {
  S.ui.expanded[el.dataset.id] = !S.ui.expanded[el.dataset.id];
  render();
};
A.goTasks = el => {
  const f = el.dataset.f;
  const v = viewOf('tasks');
  v.mode = 'list';
  v.filters =
    f === 'open'
      ? [{ f: 'status', op: 'not', v: ['done'] }]
      : f === 'done'
        ? [
            { f: 'status', op: 'is', v: ['done'] },
            { f: 'updated', op: 'is', v: ['7'] },
          ]
        : f === 'overdue'
          ? [{ f: 'due', op: 'is', v: ['overdue'] }]
          : [];
  go('tasks');
};
A.goFilteredList = el => {
  const id = el.dataset.id;
  viewOf(projectFilterKey(id, 'list')).filters = [{ f: 'status', op: 'is', v: [el.dataset.st] }];
  viewOf('p:' + id).group = 'status';
  save();
  go('project', { id, tab: 'list' }, { tab: true });
};
A.goPhase = el => {
  const id = el.dataset.id;
  Object.assign(viewOf(projectFilterKey(id, 'list')), { filters: [], q: '' });
  viewOf('p:' + id).group = 'phase';
  delete S.ui.collapsedGroups[`p:${id}:${el.dataset.v}`];
  save();
  go('project', { id, tab: 'list' }, { tab: true });
};

/* ---------- theme ---------- */
A.setTheme = el => {
  S.prefs.theme = el.dataset.v;
  save();
  render();
};
A.toggleDark = () => {
  S.prefs.theme = effectiveDark() ? 'light' : 'dark';
  save();
  S.ui.palette = null;
  render();
  toast(effectiveDark() ? 'Dark mode on' : 'Light mode on', { kind: 'info', ms: 1800 });
};
A.setPref = el => {
  S.prefs[el.dataset.k] = el.dataset.v;
  save();
  render();
};

/* ---------- popovers ---------- */
A.pop = el => {
  const d = el.dataset;
  const p = S.ui.pop;
  if (p && p.type === d.pop && p.id === d.id && p.key === d.key && p.i == (d.i != null ? +d.i : undefined) && p.field === d.field) {
    closePop();
    return;
  }
  openPop(el);
};
A.ctxBtn = el => {
  const r = el.getBoundingClientRect();
  const d = el.dataset;
  const p = S.ui.pop;
  if (p && p.type === 'ctx' && p.id === d.id && p.ctx === d.ctx && p.gk === d.gk) {
    closePop();
    return;
  }
  S.ui.popOpener = focusKey(el);
  S.ui.pop = { type: 'ctx', ctx: d.ctx, id: d.id, key: d.key, vid: d.vid, gk: d.gk, x: r.left, y: r.bottom + 4, top: r.top, w: r.width };
  render();
  $('.pop.floating .mi')?.focus({ preventScroll: true });
};
A.popPick = el => {
  const p = S.ui.pop;
  let v = el.dataset.v;
  if (p.type === 'bulk-due') return A.bulkSet({ dataset: { f: 'due', v } });
  if (p.type === 'subassignee' || (p.type === 'date' && p.field === 'subdue')) {
    const t = task(p.id);
    const sb = t?.subtasks[p.i];
    if (!sb) return;
    const k = p.type === 'subassignee' ? 'assignee' : 'due';
    v = v || null;
    S.ui.pop = null;
    mutate(() => {
      sb[k] = v;
    });
    return;
  }
  if (p.type === 'field') {
    S.ui.pop = null;
    return setField(p.id, p.field, v || null);
  }
  if (p.type === 'pstatus') {
    const pr = proj(p.id);
    mutate(() => {
      pr.status = v;
    });
    S.ui.pop = null;
    render();
    toast(`${pr.name} marked ${PSTAT[v].name}`);
    return;
  }
  if (p.type === 'role') {
    const m = mem(p.id);
    mutate(() => {
      m.role = v;
    });
    S.ui.pop = null;
    render();
    toast(`${m.name} is now ${v === 'Admin' ? 'an' : 'a'} ${v}`);
    return;
  }
  const field = {
    status: 'status',
    priority: 'priority',
    assignee: 'assignee',
    project: 'project',
    recur: 'recur',
    estimate: 'estimate',
    phase: 'phase',
    date: p.field,
  }[p.type];
  if (!field) return;
  if ((field === 'assignee' || field === 'phase') && !v) v = null;
  if (field === 'recur' && v === 'Does not repeat') v = null;
  if ((field === 'estimate' || field === 'due' || field === 'start') && !v) v = null;
  S.ui.pop = null;
  let patch = { [field]: v };
  if (field === 'status') {
    const pr = proj(tgt(p).project);
    patch = colPatch(pr, colsOf(pr).find(c => c.id === v)); // prettier-ignore
  }
  if (field === 'due' && v && p.id !== '__form') {
    const t = task(p.id);
    if (t.start && t.start > v) patch.start = v;
  }
  updateTask(p.id, patch);
};
A.popToggleLabel = el => {
  const p = S.ui.pop;
  const t = tgt(p);
  const v = el.dataset.v;
  const labels = t.labels.includes(v) ? t.labels.filter(x => x !== v) : [...t.labels, v];
  updateTask(p.id, { labels });
};
A.popToggleDep = el => {
  const p = S.ui.pop;
  const t = task(p.id);
  const v = el.dataset.v;
  updateTask(p.id, { deps: t.deps.includes(v) ? t.deps.filter(x => x !== v) : [...t.deps, v] });
};
A.popMonth = el => {
  const p = S.ui.pop;
  const m = parse(p.m);
  p.m = iso(new Date(m.getFullYear(), m.getMonth() + +el.dataset.d, 1));
  render();
};
IN.popQ = el => {
  if (S.ui.pop) {
    S.ui.pop.q = el.value;
    render();
  }
};
export const ctxTo = type => () => {
  S.ui.pop = { ...S.ui.pop, type, q: '' };
  if (type === 'date') S.ui.pop.m = iso(TODAY);
  render();
};
A.ctxStatus = ctxTo('status');
A.ctxAssign = ctxTo('assignee');
A.ctxPrio = ctxTo('priority');
A.ctxMove = ctxTo('project');
A.ctxRole = ctxTo('role');

/* ---------- tasks ---------- */
A.openTask = el => {
  const id = el.dataset.id;
  if (!task(id)) return;
  if (!canSee(proj(task(id).project))) {
    toast("You don't have access to that task", { kind: 'err' });
    return;
  }
  if (!S.ui.drawer || !document.activeElement?.closest?.('.drawer')) S.ui.drawerOpener = el.isConnected ? focusKey(el) : S.ui.drawerOpener;
  S.ui.drawer = id;
  S.ui.drawerFull = S.prefs.openTasks === 'full' || (S.ui.drawerFull && S.ui.drawer === id);
  S.ui.pop = null;
  S.ui.palette = null;
  S.ui.modals = [];
  S.ui.mention = null;
  S.ui.subOpen = null;
  S.ui.drawerTab = S.ui.drawerTab || 'comments';
  render();
  const dr = $('.drawer');
  if (dr && !dr.contains(document.activeElement)) dr.focus({ preventScroll: true });
};
A.closeDrawer = () => {
  S.ui.drawer = null;
  S.ui.drawerFull = false;
  S.ui.subOpen = null;
  render();
};
A.skipToContent = () => {
  const c = $('#main-content');
  c?.focus();
};
A.projUp = el => A._projMove(el, -1);
A.projDown = el => A._projMove(el, 1);
A._projMove = (el, d) => {
  const vis = visibleProjects().map(p => p.id);
  const i = vis.indexOf(el.dataset.id);
  const j = i + d;
  if (j < 0 || j >= vis.length) return;
  const o = D().projOrder;
  const a = o.indexOf(vis[i]),
    b = o.indexOf(vis[j]);
  [o[a], o[b]] = [o[b], o[a]];
  S.ui.pop = null;
  save();
  render();
  toast(`Moved ${proj(el.dataset.id).name} ${d < 0 ? 'up' : 'down'}`, { ms: 1600 });
};
A.toggleDrawerFull = () => {
  S.ui.drawerFull = !S.ui.drawerFull;
  render();
};
A.toggleDone = el => {
  const t = task(el.dataset.id);
  if (!t) return;
  const wasDone = t.status === 'done';
  S.ui.pop = null;
  updateTask(t.id, { status: wasDone ? (t.prevStatus && t.prevStatus !== 'done' ? t.prevStatus : 'todo') : 'done' });
  if (!wasDone) toast(`Completed “${t.title}”`, { action: 'Undo', onAction: () => updateTask(t.id, { status: t.prevStatus || 'todo' }) });
};
A.toggleFollow = el => {
  const t = task(el.dataset.id);
  mutate(() => {
    t.follow = !t.follow;
  });
  S.ui.pop = null;
  toast(t.follow ? "Following. You'll hear about comments and status changes" : 'No longer following', { ms: 2200 });
  render();
};
A.toggleFavTask = el => {
  const t = task(el.dataset.id);
  mutate(() => {
    t.fav = !t.fav;
  });
  S.ui.pop = null;
  toast(t.fav ? 'Added to favorites' : 'Removed from favorites', { ms: 1800 });
  render();
};
A.toggleFavProj = el => {
  const p = proj(el.dataset.id);
  mutate(() => {
    p.fav = !p.fav;
  });
  S.ui.pop = null;
  render();
  toast(p.fav ? `Added ${p.name} to favorites` : 'Removed from favorites', { ms: 1800 });
};
A.copyLink = el => {
  S.ui.pop = null;
  render();
  const d = el.dataset;
  const p = proj(d.pid || d.id);
  copy(`${location.origin}/#${task(d.id) ? `task/${task(d.id).key}` : p ? `project/${p.key}` : `file/${d.fid || d.id}`}`);
};
A.copyText = el => copy(el.dataset.text, 'Copied to clipboard');
A.copyEmail = el => {
  S.ui.pop = null;
  render();
  copy(mem(el.dataset.id).email, 'Email copied');
};
A.dupTask = el => {
  const t = task(el.dataset.id);
  S.ui.pop = null;
  let n;
  mutate(() => {
    n = createTask({
      ...JSON.parse(JSON.stringify(t)),
      id: uid('t'),
      key: undefined,
      title: t.title + ' (copy)',
      attachments: [],
      created: Date.now(),
      fav: false,
      follow: false,
      prs: [],
    });
  });
  toast('Task duplicated', { action: 'Open', onAction: () => A.openTask({ dataset: { id: n.id } }) });
};
A.archiveTask = el => {
  const t = task(el.dataset.id);
  const snap = snapshot();
  S.ui.pop = null;
  if (S.ui.drawer === t.id) S.ui.drawer = null;
  mutate(() => {
    t.archived = true;
    t.archivedAt = Date.now();
  });
  toast(`Archived “${t.title}”`, { action: 'Undo', onAction: () => restore(snap) });
};
export function deleteTasks(ids) {
  const set = new Set(ids);
  D().tasks = D().tasks.filter(t => !set.has(t.id));
  D().tasks.forEach(t => (t.deps = t.deps.filter(d => !set.has(d))));
  for (const c of ['comments', 'times']) D()[c] = D()[c].filter(x => !set.has(x.task));
  D().files.forEach(f => set.has(f.task) && (f.task = null)); // files stay in the project
  if (set.has(S.ui.drawer)) S.ui.drawer = null;
  ids.forEach(i => S.ui.sel.delete(i));
}
A.delTask = el => {
  const t = task(el.dataset.id);
  S.ui.pop = null;
  if (!t) return;
  const run = () => {
    const snap = snapshot();
    if (mutate(() => deleteTasks([t.id]))) toast(`Deleted “${t.title}”`, { action: 'Undo', onAction: () => restore(snap) });
  };
  if (S.prefs.confirmDel === false && !el.dataset.demo) return run();
  confirmDlg({
    title: 'Delete task?',
    body: `<b>${esc(t.title)}</b>${t.subtasks.length ? `, its ${t.subtasks.length} subtasks,` : ''} and ${commentsOf(t.id).length} comment${commentsOf(t.id).length === 1 ? '' : 's'} will be permanently deleted.`,
    ok: 'Delete task',
    danger: true,
    run,
  });
};
A.editTask = el => {
  const t = task(el.dataset.id);
  if (!t) return;
  S.ui.form = {
    title: t.title,
    desc: plainText(t.desc),
    project: t.project,
    status: t.status,
    col: t.col,
    assignee: t.assignee,
    priority: t.priority,
    due: t.due,
    start: t.start,
    labels: [...t.labels],
    subtasks: t.subtasks.map(s => ({ ...s })),
    files: [],
    recur: t.recur,
    phase: t.phase,
    more: false,
  };
  S.ui.errors = {};
  openModal({ type: 'task', edit: t.id });
};
A.newTask = el => {
  const d = el?.dataset || {};
  const pid =
    d.project ||
    curProjectId() ||
    projectFromKey(S.ui.composer?.ctx) ||
    (S.ui.drawer && task(S.ui.drawer)?.project) ||
    visibleProjects().find(p => canSee(p) && p.status !== 'complete')?.id;
  if (!proj(pid)) {
    A.newProject();
    toast('Create a project first. Tasks live inside projects.', { kind: 'info' });
    return;
  }
  S.ui.form = {
    title: '',
    desc: '',
    project: pid,
    status: 'todo',
    assignee: d.assignee || D().me,
    priority: 'medium',
    due: d.due || null,
    start: null,
    labels: [],
    subtasks: [],
    files: [],
    recur: null,
    phase: null,
    more: S.ui.form?.more || false,
  };
  S.ui.errors = {};
  openModal({ type: 'task' });
};
IN.form = el => {
  S.ui.form[el.dataset.f] = el.value;
  if (el.dataset.f === 'title' && S.ui.errors.title && el.value.trim()) {
    S.ui.errors.title = null;
    render();
  }
};
IN.formMore = el => {
  S.ui.form.more = el.checked;
};
IN.formFiles = el => {
  [...el.files].forEach(f => S.ui.form.files.push({ file: f, name: f.name, size: fsize(f.size), type: fileType(f.name) }));
  render();
};
KEY.formAddSub = el => {
  const v = el.value.trim();
  if (!v) return;
  S.ui.form.subtasks.push({ id: uid('s'), title: v, done: false });
  render();
  setTimeout(() => $('#f-sub')?.focus(), 0);
};
A.formRmSub = el => {
  S.ui.form.subtasks.splice(+el.dataset.i, 1);
  render();
};
A.formRmFile = el => {
  S.ui.form.files.splice(+el.dataset.i, 1);
  render();
};
A.submitTask = () => {
  const m = S.ui.modals[S.ui.modals.length - 1];
  const f = S.ui.form;
  const title = ($('#f-title')?.value ?? f.title).trim();
  f.title = title;
  f.desc = $('#f-desc')?.value ?? f.desc;
  if (!title) {
    S.ui.errors.title = 'Give the task a name';
    render();
    $('#f-title')?.focus();
    return;
  }
  S.ui.errors = {};
  const files = f.files.map(x => x.file);
  const base = {
    title,
    project: f.project,
    status: f.status,
    col: f.col || null,
    assignee: f.assignee,
    priority: f.priority,
    due: f.due,
    start: f.start && f.due && f.start > f.due ? f.due : f.start,
    labels: f.labels,
    recur: f.recur,
    phase: f.phase,
    subtasks: f.subtasks,
  };
  if (m.edit) {
    const t = task(m.edit);
    if (
      !mutate(() => {
        applyPatch(t, base);
        if (f.desc !== plainText(t.desc)) t.desc = f.desc ? `<p>${esc(f.desc)}</p>` : '';
      })
    )
      return;
    S.ui.modals.pop();
    render();
    handleFiles(files, { project: t.project, task: t.id });
    toast('Changes saved');
    return;
  }
  let t;
  if (
    !mutate(() => {
      t = createTask({ ...base, desc: f.desc ? `<p>${esc(f.desc)}</p>` : '', attachments: [] });
    })
  )
    return;
  handleFiles(files, { project: t.project, task: t.id });
  if (f.more) {
    Object.assign(f, { title: '', desc: '', subtasks: [], files: [] });
    render();
    setTimeout(() => $('#f-title')?.focus(), 0);
    toast(`Created ${t.key}`, { ms: 2000 });
    return;
  }
  S.ui.modals.pop();
  fxSet({ added: t.id });
  render();
  toast(`Created ${t.key} in ${proj(t.project).name}`, { action: 'Open', onAction: () => A.openTask({ dataset: { id: t.id } }) });
};

/* inline composer */
A.startComposer = el => {
  S.ui.composer = { ctx: el.dataset.ctx, group: el.dataset.group, gb: JSON.parse(el.dataset.gb || '{}') };
  S.ui.pop = null;
  render();
  setTimeout(() => $('#composer-in')?.focus(), 0);
};
A.cancelComposer = () => {
  S.ui.composer = null;
  render();
};
KEY.commitComposer = () => A.commitComposer();
A.commitComposer = () => {
  const c = S.ui.composer;
  const el = $('#composer-in');
  const v = el?.value.trim();
  if (!c) return;
  if (!v) {
    A.cancelComposer();
    return;
  }
  const titles = el.hasAttribute('data-bulk-lines')
    ? v
        .split(/\r\n?|\n/)
        .map(line => line.trim())
        .filter(Boolean)
    : [v];
  if (titles.some(title => title.length > 500)) {
    toast('Task titles must be 500 characters or fewer.', { kind: 'err' });
    return;
  }
  // Leave room in the 5 MiB sync request for each task's metadata.
  if (titles.length > 1 && (titles.length > 5000 || new TextEncoder().encode(JSON.stringify(titles)).length + titles.length * 1024 > 5 * 1024 * 1024)) {
    toast('This list is too large. Paste it in smaller batches.', { kind: 'err' });
    return;
  }
  const f = { ...c.gb };
  f.project = f.project || projectFromKey(c.ctx) || curProjectId() || visibleProjects()[0]?.id;
  if (!f.project) return A.newTask();
  if (c.ctx === 'mytasks') f.assignee = D().me;
  const order = D().tasks.reduce((max, t) => Math.max(max, t.order), 0);
  mutate(() => titles.forEach((title, index) => createTask({ ...f, title, order: order + index + 1 })));
  if (titles.length > 1) toast(`Created ${titles.length} tasks`);
  setTimeout(() => $('#composer-in')?.focus(), 0);
};
KEY.commitTitle = el => DBL._commitTitle(el);
DBL.editTitle = el => {
  const row = el.closest('[data-task-row]');
  if (!row) return;
  S.ui.drawer = null;
  S.ui.editCell = { id: row.dataset.taskRow, f: 'title' };
  render();
  const i = $('#edit-title');
  if (i) {
    i.focus();
    i.select();
  }
};
DBL._commitTitle = el => {
  const c = S.ui.editCell;
  if (!c) return;
  S.ui.editCell = null;
  const v = el.value.trim();
  if (v && v !== task(c.id).title) updateTask(c.id, { title: v });
  else render();
};
DBL.editCell = el => {
  S.ui.drawer = null;
  S.ui.editCell = { id: el.dataset.id || el.closest('[data-id]').dataset.id, f: el.dataset.f };
  render();
  const i = $('#edit-cell');
  if (i) {
    i.focus();
    i.select();
  }
};
A.editCell = el => DBL.editCell(el);
KEY.commitCell = el => {
  const c = S.ui.editCell;
  if (!c) return;
  S.ui.editCell = null;
  const v = el.value.trim();
  if (c.f === 'title' && !v) {
    render();
    return;
  }
  if (c.f === 'estimate' && v && !parseEstimate(v)) {
    render();
    toast(`Can't read “${v}” as an estimate. Write it like 30m, 4h, 1.5d or 1w 2d.`, { kind: 'err' });
    return;
  }
  updateTask(c.id, { [c.f]: v || null });
};
BLUR.commitCell = el => KEY.commitCell(el);
BLUR.commitTitle = el => DBL._commitTitle(el);
BLUR.commitDrawerTitle = el => {
  const t = task(el.dataset.id);
  const v = el.value.trim();
  if (t && v && v !== t.title) updateTask(t.id, { title: v });
};
KEY.blur = el => el.blur();

/* subtasks */
A.toggleSub = el => {
  const t = task(el.dataset.id);
  const s = t.subtasks.find(x => x.id === el.dataset.sid);
  if (!s.done) fxSet({ done: s.id });
  mutate(() => {
    s.done = !s.done;
  });
  if (s.done) suggestDone(t);
};
A.rmSub = el => {
  const t = task(el.dataset.id);
  mutate(() => {
    t.subtasks = t.subtasks.filter(x => x.id !== el.dataset.sid);
  });
};
KEY.addSub = el => {
  const t = task(el.dataset.id);
  const v = el.value.trim();
  if (!v) return;
  const nid = uid('s');
  fxSet({ added: nid });
  mutate(() => {
    t.subtasks.push({ id: nid, title: v, done: false });
  });
  setTimeout(() => $('#d-sub')?.focus(), 0);
};
A.expandRow = el => {
  S.ui.openTasks[el.dataset.id] = !S.ui.openTasks[el.dataset.id];
  render();
};

/* time */
A.logTime = () => {
  const el = $('#tm-dur');
  const mins = parseMins(el.value);
  if (!mins || mins > 10000) {
    toast('Enter a time such as 1h 30m, 45m or 1:30', { kind: 'err' });
    return el.focus();
  }
  const date = $('#tm-date').value || iso(TODAY);
  mutate(() => D().times.push({ id: uid('e'), task: el.dataset.id, by: D().me, at: Date.now(), date, mins, note: $('#tm-note').value.trim() }));
  toast(`Logged ${fmtMins(mins)}`);
};
A.delTime = el => {
  const snap = snapshot();
  mutate(() => {
    D().times = D().times.filter(e => e.id !== el.dataset.id);
  });
  toast('Time entry deleted', { action: 'Undo', onAction: () => restore(snap) });
};

/* attachments */
A.rmAttach = el => {
  const t = task(el.dataset.id);
  const f = t.attachments.find(a => a.id === el.dataset.aid);
  mutate(() => {
    t.attachments = t.attachments.filter(a => a.id !== el.dataset.aid);
    const file = D().files.find(x => x.id === el.dataset.aid);
    if (file) file.task = null; // it stays in the project's files
  });
  toast(`Detached ${f.name}. It is still in the project files.`);
};
A.filePreview = el => {
  const t = task(el.dataset.tid);
  const f = t.attachments.find(a => a.id === el.dataset.aid);
  openModal({ type: 'filePreview', file: f, tid: t.id });
};
A.previewFile = el => {
  const f = D().files.find(x => x.id === el.dataset.id);
  S.ui.pop = null;
  if (f) openModal({ type: 'filePreview', file: f, tid: f.task });
};
/* comments */
IN.draft = el => {
  const id = el.dataset.id;
  S.ui.drafts[id] = el.value;
  const before = el.value.slice(0, el.selectionStart);
  const m = before.match(/(?:^|\s)@([A-Za-z]*)$/);
  const prev = JSON.stringify(S.ui.mention);
  S.ui.mention = m ? { tid: id, q: m[1] } : null;
  if (prev !== JSON.stringify(S.ui.mention)) render();
  if (el.dataset.autosize != null) autosize(el);
};
A.pickMention = el => {
  const id = el.dataset.id;
  const d = S.ui.drafts[id] || '';
  S.ui.drafts[id] = d.replace(/@([A-Za-z]*)$/, '@' + el.dataset.name + ' ');
  S.ui.mention = null;
  render();
  const ta = $('#d-cmt');
  if (ta) {
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }
};
A.insertAt = el => {
  const id = el.dataset.id;
  const d = S.ui.drafts[id] || '';
  S.ui.drafts[id] = d + (d && !d.endsWith(' ') ? ' @' : '@');
  S.ui.mention = { tid: id, q: '' };
  render();
  const ta = $('#d-cmt');
  if (ta) {
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }
};
KEY.postComment = el => A.postComment(el);
A.postComment = el => {
  const id = el.dataset.id;
  const txt = (S.ui.drafts[id] || '').trim();
  if (!txt) {
    $('#d-cmt, #inbox-reply')?.focus();
    return;
  }
  if (
    mutate(() => {
      D().comments.push({ id: uid('c'), task: id, by: D().me, at: Date.now(), text: txt, re: {} });
      S.ui.drafts[id] = '';
      S.ui.mention = null;
      S.ui.drawerTab = 'comments';
    })
  ) {
    if (S.ui.route === 'inbox') toast('Reply posted');
  }
};
A.editComment = el => {
  const { id, text } = D().comments.find(x => x.id === el.dataset.id);
  S.ui.editCmt = { id, text };
  render();
  $('#cmt-edit')?.focus();
};
IN.editComment = el => {
  S.ui.editCmt.text = el.value;
  autosize(el);
};
A.cancelComment = () => {
  S.ui.editCmt = null;
  render();
};
KEY.saveComment = () => A.saveComment();
A.saveComment = () => {
  const { id, text } = S.ui.editCmt;
  const c = D().comments.find(x => x.id === id);
  if (!text.trim()) return $('#cmt-edit')?.focus();
  S.ui.editCmt = null;
  if (c && c.text !== text.trim()) mutate(() => (c.text = text.trim()));
  else render();
};
A.delComment = el => {
  const c = D().comments.find(x => x.id === el.dataset.id);
  const snap = snapshot();
  mutate(() => {
    D().comments = D().comments.filter(x => x !== c);
  });
  toast('Comment deleted', { action: 'Undo', onAction: () => restore(snap) });
};
A.react = el => {
  const c = D().comments.find(x => x.id === el.dataset.id);
  const e = el.dataset.e;
  S.ui.pop = null;
  mutate(() => {
    c.re = c.re || {};
    const l = c.re[e] || [];
    c.re[e] = l.includes(D().me) ? l.filter(x => x !== D().me) : [...l, D().me];
  });
};

/* rich text description */
document.addEventListener('mousedown', e => {
  const b = e.target.closest('[data-cmd]');
  if (!b) return;
  e.preventDefault();
  const [cmd, arg] = b.dataset.cmd.split(':');
  if (cmd === 'createLink') {
    const s = String(getSelection());
    if (/^https?:\/\//.test(s)) document.execCommand('createLink', false, s);
    else toast('Select a URL starting with https:// to turn it into a link', { kind: 'info' });
  } else document.execCommand(cmd, false, arg ? `<${arg}>` : null);
  const ed = document.getElementById(b.parentElement.getAttribute('aria-controls'));
  if (ed) saveRte(ed);
});
function saveRte(ed) {
  const page = 'rtePage' in ed.dataset;
  const x = page ? D().pages.find(g => g.id === ed.dataset.rte) : task(ed.dataset.rte);
  if (!x) return;
  x[page ? 'body' : 'desc'] = ed.innerHTML;
  x.updated = Date.now();
  save();
}
document.addEventListener('input', e => {
  const ed = e.target.closest?.('[data-rte]');
  if (ed) saveRte(ed);
});

/* selection & bulk */
A.selRow = el => {
  const id = el.dataset.id;
  S.ui.sel.has(id) ? S.ui.sel.delete(id) : S.ui.sel.add(id);
  render();
};
A.selAll = el => {
  const ids = $$('[data-task-row]', el.closest('.tlist')).map(r => r.dataset.taskRow);
  const all = ids.every(i => S.ui.sel.has(i));
  ids.forEach(i => (all ? S.ui.sel.delete(i) : S.ui.sel.add(i)));
  render();
};
A.clearSel = () => {
  S.ui.sel.clear();
  render();
};
A.bulkSet = el => {
  const f = el.dataset.f;
  const v = el.dataset.v || null;
  const ids = [...S.ui.sel];
  const p = f === 'status' && selProject();
  const patch = p
    ? colPatch(
        p,
        colsOf(p).find(c => c.id === v),
      )
    : { [f]: v };
  S.ui.pop = null;
  const of = t => (f === 'due' && v && t.start > v ? { due: v, start: v } : patch); // a start can't come after the due date
  if (mutate(() => ids.forEach(id => applyPatch(task(id), of(task(id)))))) toast(`Updated ${ids.length} task${ids.length > 1 ? 's' : ''}`);
};
/* Puts a label on all selected tasks, or takes it off when all have it. */
A.bulkLabel = el => {
  const v = el.dataset.v;
  const ts = [...S.ui.sel].map(task);
  const all = ts.every(t => t.labels.includes(v));
  mutate(() => ts.forEach(t => applyPatch(t, { labels: all ? t.labels.filter(x => x !== v) : [...new Set([...t.labels, v])] })));
};
A.bulkDelete = () => {
  const ids = [...S.ui.sel];
  confirmDlg({
    title: `Delete ${ids.length} task${ids.length > 1 ? 's' : ''}?`,
    body: 'The selected tasks, their subtasks, and comments will be permanently deleted.',
    ok: `Delete ${ids.length} task${ids.length > 1 ? 's' : ''}`,
    danger: true,
    run: () => {
      const snap = snapshot();
      if (mutate(() => deleteTasks(ids))) toast(`Deleted ${ids.length} tasks`, { action: 'Undo', onAction: () => restore(snap) });
    },
  });
};

/* views: sort, group, filters, columns */
A.sortBy = el => {
  const v = viewOf(el.dataset.key);
  const f = el.dataset.f;
  if (S.ui.justResized) return;
  v.sort = v.sort.f === f ? { f, dir: -v.sort.dir } : { f, dir: 1 };
  save();
  render();
};
A.setSort = el => {
  const v = viewOf(el.dataset.key);
  v.sort = { f: el.dataset.v, dir: v.sort.dir || 1 };
  S.ui.pop = null;
  save();
  render();
};
A.setSortDir = el => {
  viewOf(el.dataset.key).sort.dir = +el.dataset.v;
  save();
  render();
};
A.setGroup = el => {
  viewOf(el.dataset.key).group = el.dataset.v;
  S.ui.pop = null;
  save();
  render();
};
A.toggleGroup = el => {
  const gk = el.dataset.gk;
  S.ui.collapsedGroups[gk] = el.getAttribute('aria-expanded') === 'true';
  render();
};
A.setViewMode = el => {
  viewOf(el.dataset.key).mode = el.dataset.v;
  save();
  render();
};
A.toggleCol2 = el => {
  const v = viewOf(el.dataset.key);
  const c = el.dataset.v;
  v.hidden = v.hidden.includes(c) ? v.hidden.filter(x => x !== c) : [...v.hidden, c];
  save();
  render();
};
A.resetCols = el => {
  viewOf(el.dataset.key).colW = {};
  S.ui.pop = null;
  save();
  render();
};
IN.viewQ = el => {
  viewOf(el.dataset.key).q = el.value;
  render();
};
A.boardLane = el => {
  viewOf(el.dataset.key).boardLane = el.dataset.v;
  S.ui.composer = null;
  save();
  render();
};
A.toggleBoardField = el => {
  const v = viewOf(el.dataset.key);
  const id = el.dataset.v;
  const fields = v.boardFields || [];
  v.boardFields = fields.includes(id) ? fields.filter(f => f !== id) : [...fields, id];
  save();
  render();
};
A.addFilter = el => {
  const v = viewOf(el.dataset.key);
  v.filters.push({ f: el.dataset.f, op: 'is', v: [] });
  if (S.ui.pop?.type === 'filter') S.ui.pop.edit = v.filters.length - 1;
  else {
    const r = el.getBoundingClientRect();
    S.ui.pop = { type: 'filter', key: el.dataset.key, x: r.left, y: r.bottom + 4, edit: v.filters.length - 1 };
  }
  save();
  render();
};
A.fEdit = el => {
  const p = S.ui.pop;
  p.edit = p.edit === +el.dataset.i ? null : +el.dataset.i;
  render();
};
A.fToggleVal = el => {
  const f = viewOf(el.dataset.key).filters[+el.dataset.i];
  const x = el.dataset.v;
  f.v = f.v.includes(x) ? f.v.filter(y => y !== x) : [...f.v, x];
  save();
  render();
};
A.rmFilter = el => {
  const v = viewOf(el.dataset.key);
  v.filters.splice(+el.dataset.i, 1);
  if (S.ui.pop && S.ui.pop.type === 'fvals') S.ui.pop = null;
  if (S.ui.pop?.type === 'filter') S.ui.pop.edit = null;
  save();
  render();
};
A.clearFilters = el => {
  const v = viewOf(el.dataset.key);
  v.filters = [];
  v.q = '';
  S.ui.pop = null;
  save();
  render();
};
IN.fField = el => {
  const f = viewOf(el.dataset.key).filters[+el.dataset.i];
  f.f = el.value;
  f.v = [];
  S.ui.pop.edit = +el.dataset.i;
  save();
  render();
};
IN.fOp = el => {
  viewOf(el.dataset.key).filters[+el.dataset.i].op = el.value;
  save();
  render();
};
A.saveView = el => {
  const key = projectFilterKey(el.dataset.id, S.ui.params.tab);
  const filters = key ? structuredClone(viewOf(key).filters) : [];
  openModal({ type: 'saveView', pid: el.dataset.id, filters, nf: filters.length });
};
A.saveViewSubmit = () => {
  const m = S.ui.modals[S.ui.modals.length - 1];
  const name = $('#sv-name').value.trim() || 'Untitled view';
  const type = $('#sv-type').value;
  const sv = { id: uid('v'), project: m.pid, name, type, filters: m.filters };
  D().savedViews.push(sv);
  save();
  S.ui.modals.pop();
  go('project', { id: m.pid, tab: 'v:' + sv.id }, { tab: true });
  toast(`Saved view “${name}”`);
};
A.renameView = el => {
  const v = D().savedViews.find(x => x.id === el.dataset.id);
  S.ui.pop = null;
  openModal({
    type: 'prompt',
    title: 'Rename view',
    label: 'View name',
    value: v.name,
    run: val => {
      if (val) {
        v.name = val;
        save();
      }
    },
  });
};
A.delView = el => {
  const v = D().savedViews.find(x => x.id === el.dataset.id);
  S.ui.pop = null;
  D().savedViews = D().savedViews.filter(x => x !== v);
  save();
  if (S.ui.params.tab === 'v:' + v.id) go('project', { id: v.project, tab: 'list' }, { tab: true });
  else render();
  toast(`Deleted view “${v.name}”`);
};

/* board column menu */
A.boardMove = el => {
  const p = proj(projectFromKey(S.ui.pop?.key));
  const column = p && colsOf(p).find(c => c.id === el.dataset.v);
  const cards = $$('.board [data-a="selRow"]:checked').map(input => task(input.dataset.id));
  const ts = cards.filter(t => t && t.project === p?.id && !t.archived && colOf(p, t).id !== column?.id);
  S.ui.pop = null;
  if (!column || !ts.length) return render();
  const snap = snapshot();
  mutate(() => {
    ts.forEach(t => applyPatch(t, colPatch(p, column)));
    S.ui.sel.clear();
  });
  ($(`.board .board-select[data-id="${CSS.escape(ts[0].id)}"]`) || $('[data-pop="board-opts"]'))?.focus({ preventScroll: true });
  toast(`Moved ${ts.length} task${ts.length === 1 ? '' : 's'} to ${column.name}`, { action: 'Undo', onAction: () => restore(snap) });
};
A.toggleCol = el => {
  delete S.ui.collapsedCols[el.dataset.ck];
  render();
};
A.colCollapse = el => {
  const { key } = S.ui.pop;
  colTasks(key, el.dataset.id).forEach(t => S.ui.sel.delete(t.id));
  S.ui.collapsedCols[key + ':' + el.dataset.id] = true;
  S.ui.pop = null;
  render();
};
A.colAdd = el => {
  const { key, gk } = S.ui.pop;
  const add = $$('[data-a="startComposer"][data-gk]').find(button => button.dataset.ctx === key && button.dataset.gk === (gk || el.dataset.id));
  if (add) A.startComposer(add);
};
export function colTasks(key, id, group) {
  const p = proj(projectFromKey(key));
  const menu = $$('.board [data-ctx="column"]').find(button => button.dataset.key === key && button.dataset.gk === group);
  const { laneField, laneValue } = menu?.closest('[data-drop-col]')?.dataset || {};
  return (p ? tasksOf(p.id) : allTasks()).filter(t => colOf(p, t).id === id && (!laneField || (t[laneField] || '') === laneValue));
}
A.colDoneAll = el => {
  const ts = colTasks(S.ui.pop.key, el.dataset.id, S.ui.pop.gk);
  S.ui.pop = null;
  if (!ts.length) {
    render();
    return;
  }
  const snap = snapshot();
  if (mutate(() => ts.forEach(t => applyPatch(t, { status: 'done' }))))
    toast(`Marked ${ts.length} tasks as done`, { action: 'Undo', onAction: () => restore(snap) });
};
A.colArchive = el => {
  const ts = colTasks(S.ui.pop.key, el.dataset.id, S.ui.pop.gk);
  S.ui.pop = null;
  const snap = snapshot();
  if (
    mutate(() =>
      ts.forEach(t => {
        t.archived = true;
        t.archivedAt = Date.now();
      }),
    )
  )
    toast(`Archived ${ts.length} completed tasks`, { action: 'Undo', onAction: () => restore(snap) });
};
A.colSortPrio = el => {
  const ts = colTasks(S.ui.pop.key, el.dataset.id, S.ui.pop.gk).sort((a, b) => PR[b.priority].w - PR[a.priority].w);
  const base = Math.min(...ts.map(t => t.order));
  S.ui.pop = null;
  mutate(() => ts.forEach((t, i) => (t.order = base + i * 0.001)));
};

/* calendar & timeline */
A.calNav = el => {
  const d = +el.dataset.d;
  const cur = parse(S.ui.calDate);
  S.ui.calDate = d === 0 ? iso(TODAY) : S.ui.calMode === 'month' ? iso(new Date(cur.getFullYear(), cur.getMonth() + d, 1)) : iso(addD(cur, d * 7));
  render();
};
A.tlToday = () => {
  const r = $('#tl-right');
  if (r) r.scrollTo({ left: Math.max(0, +$('.tl').dataset.tlToday - 160), behavior: 'smooth' });
};
A.tlFlip = el => {
  S.ui[el.dataset.k] = !S.ui[el.dataset.k];
  render();
};
/* Collapses groups of the timeline, or opens them. */
function tlShut(buttons, shut) {
  const saved = tlOf($('.tl').dataset.tlKey).shut;
  for (const b of buttons)
    if (shut) saved[b.dataset.gk] = true;
    else delete saved[b.dataset.gk];
  save();
  render();
}
A.tlShut = el => tlShut([el], el.getAttribute('aria-expanded') === 'true');
A.tlAll = el => tlShut($$('.tl [data-gk]'), el.getAttribute('aria-expanded') === 'true');
A.tlZoom = el => {
  tlOf(el.dataset.key).zoom = el.dataset.v;
  save();
  render();
};
A.tlPrint = () => {
  closePop();
  print();
};
/* Puts a task without a due date on the day that was clicked, or on today from the keyboard. */
A.tlSchedule = (el, e) => {
  const { tlStart, dw } = $('.tl').dataset;
  const day = e.detail ? iso(addD(parse(tlStart), Math.floor((e.clientX - $('.tl-grid').getBoundingClientRect().left) / dw))) : iso(TODAY);
  const { id, title, start, due } = task(el.dataset.id);
  updateTask(id, { start: start && start < day ? start : day, due: day });
  toast(`Scheduled “${title}” for ${fmtDate(day)}`, { action: 'Undo', onAction: () => updateTask(id, { start, due }) });
};
A.tlGroup = el => {
  tlOf(el.dataset.key).group = el.dataset.v;
  save();
  render();
};

/* projects */
IN.projQ = el => {
  S.ui.projQ = el.value;
  render();
};
IN.projStatus = el => {
  S.ui.projStatus = el.value;
  render();
};
IN.projSort = el => {
  S.ui.projSort = el.value;
  render();
};
A.clearProjFilters = () => {
  S.ui.projQ = '';
  S.ui.projStatus = 'all';
  render();
};
A.newProject = () => {
  S.ui.pform = { name: '', desc: '', icon: 'folder', color: 'indigo', team: me().team, lead: D().me, due: dOff(30), tmpl: 'blank' };
  S.ui.errors = {};
  S.ui.pop = null;
  openModal({ type: 'project' });
};
A.editProject = el => {
  const p = proj(el.dataset.id);
  S.ui.pop = null;
  S.ui.pform = { name: p.name, desc: p.desc, icon: p.icon, color: p.color, team: p.team, lead: p.lead, due: p.due, tmpl: 'blank' };
  S.ui.errors = {};
  openModal({ type: 'project', edit: p.id });
};
IN.pform = el => {
  S.ui.pform[el.dataset.f] = el.value;
  if (el.dataset.f === 'name' && S.ui.errors.pname && el.value.trim()) {
    S.ui.errors.pname = null;
    render();
  }
};
A.pformSet = el => {
  S.ui.pform[el.dataset.f] = el.dataset.v;
  if (el.dataset.f === 'tmpl') {
    const t = TEMPLATES.find(x => x.id === el.dataset.v);
    if (t && S.ui.pform.icon === 'folder') S.ui.pform.icon = t.icon === 'file' ? 'folder' : t.icon;
  }
  render();
};
export function makeKey(name) {
  let k = name
    .split(/\s+/)
    .map(w => w[0] || '')
    .join('')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 3);
  if (k.length < 2)
    k =
      name
        .replace(/[^A-Za-z]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'PRJ';
  while (D().projects.some(p => p.key === k)) k += 'X';
  return k;
}
export function createProject(f, tmplId) {
  const p = {
    id: uid('p'),
    key: makeKey(f.name),
    name: f.name,
    icon: f.icon,
    color: f.color,
    status: 'planning',
    team: f.team,
    lead: f.lead,
    due: f.due || dOff(30),
    start: f.start || dOff(0),
    fav: false,
    members: [...new Set([D().me, f.lead])],
    desc: f.desc || '',
    columns: f.columns || [],
    fields: f.fields || [],
    phases: f.phases || [],
    perms: {},
    access: 'workspace',
    last: 0,
  };
  D().projects.push(p);
  D().projOrder.unshift(p.id);
  const tm = TEMPLATES.find(t => t.id === tmplId);
  (tm?.tasks || []).forEach((title, i) =>
    createTask({
      project: p.id,
      title,
      status: i === 0 ? 'todo' : 'backlog',
      assignee: i === 0 ? D().me : null,
      priority: i === 0 ? 'high' : 'medium',
      due: dOff(5 + i * 5),
      start: dOff(i * 5),
    }),
  );
  return p;
}
A.submitProject = () => {
  const m = S.ui.modals[S.ui.modals.length - 1];
  const f = S.ui.pform;
  f.name = ($('#p-name')?.value || '').trim();
  f.desc = $('#p-desc')?.value || '';
  if (!f.name) {
    S.ui.errors.pname = 'Give the project a name';
    render();
    $('#p-name')?.focus();
    return;
  }
  if (m.edit) {
    const p = proj(m.edit);
    if (
      mutate(() =>
        Object.assign(p, {
          name: f.name,
          desc: f.desc,
          icon: f.icon,
          color: f.color,
          team: f.team,
          lead: f.lead,
          due: f.due,
          members: [...new Set([...p.members, f.lead])],
        }),
      )
    ) {
      S.ui.modals.pop();
      render();
      toast('Project updated');
    }
    return;
  }
  let p;
  if (
    !mutate(() => {
      p = createProject(f, f.tmpl);
    })
  )
    return;
  S.ui.modals.pop();
  go('project', { id: p.id, tab: f.tmpl === 'blank' ? 'overview' : S.prefs.defaultTab || 'board' });
  toast(`Created ${p.name}${tasksOf(p.id).length ? ` with ${tasksOf(p.id).length} starter tasks` : ''}`);
};
A.editPhase = el => {
  const p = proj(el.dataset.id);
  const old = p.phases.find(f => f.id === el.dataset.v);
  // A new phase starts the day after the last one ends.
  const last = p.phases.map(f => f.end).sort().at(-1); // prettier-ignore
  const start = old ? old.start || '' : last ? iso(addD(parse(last), 1)) : p.start || iso(TODAY);
  S.ui.errors = {};
  openModal({ type: 'phase', pid: p.id, old: old && { ...old }, name: old?.name || '', start, end: old?.end || '' });
};
IN.phaseForm = el => {
  S.ui.modals.at(-1)[el.dataset.f] = el.value;
};
A.savePhase = () => {
  const { pid, old, name, start, end } = S.ui.modals.at(-1);
  S.ui.errors = {
    ...(!name.trim() && { phaseName: 'Give the phase a name' }),
    ...(!start && { phaseStart: 'Choose the first day' }),
    ...(!end && { phaseEnd: 'Choose the last day' }),
    ...(end && start > end && { phaseEnd: 'This is before the start' }),
  };
  if (Object.keys(S.ui.errors).length) return render();
  const p = proj(pid);
  const phase = { id: old?.id || uid('ph'), name: name.trim(), start, end };
  const i = p.phases.findIndex(f => f.id === phase.id);
  S.ui.modals.pop();
  mutate(() => {
    if (!p.phases.length) viewOf('p:' + pid).group = 'phase';
    p.phases = i < 0 ? [...p.phases, phase] : p.phases.with(i, phase);
  });
  toast(old ? 'Phase saved' : 'Phase added');
};
A.delPhase = () => {
  const { pid, old } = S.ui.modals.at(-1);
  const p = proj(pid);
  const snap = snapshot();
  S.ui.modals.pop();
  mutate(() => (p.phases = p.phases.filter(m => m.id !== old.id)));
  toast(`Deleted ${old.name}`, { action: 'Undo', onAction: () => restore(snap) });
};
/* The first day of a plan: the earliest date of the project, its phases and its tasks. */
const firstDay = p => [p.start, ...p.phases.map(phaseStart), ...tasksOf(p.id).flatMap(t => [t.start, t.due])].filter(Boolean).sort()[0];
A.dupProject = el => {
  const p = proj(el.dataset.id);
  const from = firstDay(p);
  if (!from) return dupProject(p, 0);
  openModal({
    type: 'prompt',
    title: 'Duplicate project',
    label: 'First day of the copy',
    hint: 'All its dates move along. The first day is now ' + fmtDate(from, true) + '.',
    input: 'date',
    value: from,
    ok: 'Duplicate',
    run: v => dupProject(p, isDate(v) ? diffD(parse(v), parse(from)) : 0),
  });
};
function dupProject(p, days) {
  const by = d => d && iso(addD(parse(d), days));
  const dates = p.fields.filter(f => f.type === 'date').map(f => f.id);
  S.ui.pop = null;
  let n;
  mutate(() => {
    const phases = p.phases.map(f => ({ ...f, start: by(f.start), end: by(f.end) }));
    n = createProject({ ...p, name: p.name + ' copy', start: by(p.start || firstDay(p)), due: by(p.due), phases }, 'blank');
    n.due = by(p.due);
    const ids = new Map(tasksOf(p.id).map(t => [t.id, uid('t')]));
    const deps = [];
    for (const [old, id] of ids) {
      const t = JSON.parse(JSON.stringify(task(old)));
      const c = createTask({
        ...t,
        start: by(t.start),
        due: by(t.due),
        subtasks: t.subtasks.map(s => ({ ...s, due: by(s.due) })),
        custom: Object.fromEntries(Object.entries(t.custom).map(([k, v]) => [k, dates.includes(k) ? by(v) : v])),
        lags: Object.fromEntries(Object.entries(t.lags).flatMap(([d, lag]) => (ids.has(d) ? [[ids.get(d), lag]] : []))),
        id,
        key: undefined,
        project: n.id,
        status: 'todo',
        deps: [],
        rels: task(old)
          .rels.filter(r => ids.has(r.task))
          .map(r => ({ ...r, task: ids.get(r.task) })),
        attachments: [],
        fav: false,
      });
      deps.push([
        c,
        task(old)
          .deps.map(d => ids.get(d))
          .filter(Boolean),
      ]);
    }
    deps.forEach(([c, d]) => (c.deps = d));
  });
  toast(`Duplicated ${p.name}`, { action: 'Open', onAction: () => go('project', { id: n.id }) });
}
/* How long a task waits after one of its blockers. */
A.editLag = el => {
  const t = task(el.dataset.id);
  const from = task(el.dataset.v);
  openModal({
    type: 'prompt',
    title: 'Lag',
    label: 'Working days to wait',
    hint: `Between the end of “${from.title}” and the start of “${t.title}”.${t.auto ? '' : ' Turn on automatic scheduling to have the dates follow it.'}`,
    value: String(t.lags[from.id] || 0),
    run(v) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > MAX_LAG) return toast(`Enter whole days, from 0 to ${MAX_LAG}`, { kind: 'err' });
      const { [from.id]: _old, ...rest } = t.lags;
      updateTask(t.id, { lags: n ? { ...rest, [from.id]: n } : rest });
    },
  });
};
A.archiveProject = el => {
  const p = proj(el.dataset.id);
  S.ui.pop = null;
  confirmDlg({
    title: `Archive ${p.name}?`,
    body: 'The project will be hidden from the sidebar and project lists. Tasks, files, and comments are kept, and you can restore it from Settings → Projects.',
    ok: 'Archive project',
    icon: 'archive',
    run: () => {
      const snap = snapshot();
      if (
        mutate(() => {
          p.archived = true;
          p.archivedAt = Date.now();
        })
      ) {
        if (S.ui.route === 'project' && S.ui.params.id === p.id) go('projects');
        toast(`Archived ${p.name}`, { action: 'Undo', onAction: () => restore(snap) });
      }
    },
  });
};
A.restoreProject = el => {
  const p = proj(el.dataset.id);
  mutate(() => {
    p.archived = false;
    p.archivedAt = null;
  });
  toast(`Restored ${p.name}`);
};
A.delProject = el => {
  const p = proj(el.dataset.id);
  S.ui.pop = null;
  const n = tasksOf(p.id).length;
  confirmDlg({
    title: `Delete ${p.name}?`,
    body: `This deletes the project and its <b>${n} task${n === 1 ? '' : 's'}</b>, files, and comments for everyone. You can undo it right away, but not later.`,
    ok: 'Delete project',
    danger: true,
    typeName: p.name,
    run: () => {
      const snap = snapshot();
      if (
        mutate(() => {
          const ids = tasksOf(p.id).map(t => t.id);
          D()
            .tasks.filter(t => t.project === p.id)
            .forEach(t => ids.push(t.id));
          deleteTasks(ids);
          D().projects = D().projects.filter(x => x !== p);
          D().projOrder = D().projOrder.filter(x => x !== p.id);
          D().files = D().files.filter(f => f.project !== p.id);
          for (const c of ['savedViews', 'baselines', 'pages']) D()[c] = D()[c].filter(x => x.project !== p.id);
        })
      ) {
        if (S.ui.route === 'project' && S.ui.params.id === p.id) go('projects');
        toast(`Deleted ${p.name}`, { action: 'Undo', onAction: () => restore(snap) });
      }
    },
  });
};

/* sharing & invites */
A.share = el => {
  const id = el.dataset.id || curProjectId();
  S.ui.shareQ = '';
  S.ui.pop = null;
  openModal({ type: 'share', id });
};
IN.shareQ = el => {
  S.ui.shareQ = el.value;
  render();
};
A.shareAdd = el => {
  const p = proj(el.dataset.id);
  const m = mem(el.dataset.mid);
  mutate(() => {
    p.members.push(m.id);
  });
  S.ui.shareQ = '';
  render();
  toast(`${m.name} can now edit ${p.name}`);
};
A.shareInvite = () => {
  const m = S.ui.modals[S.ui.modals.length - 1];
  const p = proj(m.id);
  const v = ($('#share-in')?.value || '').trim();
  const perm = $('#share-perm')?.value;
  if (!v) {
    $('#share-in')?.focus();
    return;
  }
  const ex = D().members.find(x => x.email.toLowerCase() === v.toLowerCase() || x.name.toLowerCase() === v.toLowerCase());
  if (ex) {
    if (!p.members.includes(ex.id))
      mutate(() => {
        p.members.push(ex.id);
        p.perms[ex.id] = perm;
      });
    S.ui.shareQ = '';
    render();
    toast(`Shared with ${ex.name}`);
    return;
  }
  if (!/^\S+@\S+\.\S+$/.test(v)) {
    toast('Enter a valid email address, like name@company.com', { kind: 'err' });
    return;
  }
  busy('share-btn', async () => {
    const [l] = await invite([v], 'Guest', p.team);
    mutate(() => {
      p.members.push(l.id);
      p.perms[l.id] = perm;
    });
    S.ui.shareQ = '';
    showLinks([l]);
  });
};
IN.sharePerm = el => {
  const p = proj(el.dataset.id);
  const mid = el.dataset.mid;
  if (el.value === '__remove') {
    const snap = snapshot();
    mutate(() => {
      p.members = p.members.filter(x => x !== mid);
    });
    toast(`Removed ${mem(mid).name}`, { action: 'Undo', onAction: () => restore(snap) });
  } else {
    mutate(() => {
      p.perms[mid] = el.value;
    });
    toast(`${mem(mid).name}: ${el.value}`, { ms: 1800 });
  }
};
IN.shareAccess = el => {
  const p = proj(el.dataset.id);
  mutate(() => {
    p.access = el.value;
    p.private = el.value === 'private';
  });
};
/* Creates sign-in links for new people. The server emails them if it can; otherwise the inviter passes them on. */
async function invite(emails, role, team) {
  await flush();
  const { links } = await api('POST', '/api/invites', { emails, role, team });
  await poll();
  return links;
}
export function showLinks(links, title = links.every(l => l.sent) ? 'Invites sent' : 'Send these invite links') {
  openModal({ type: 'links', title, links: links.map(l => ({ label: l.email, url: location.origin + l.path, sent: l.sent })) });
}
const isAdmin = () => ['Owner', 'Admin'].includes(me().role);
A.invite = () => {
  S.ui.pop = null;
  if (!isAdmin()) {
    render();
    toast('Only admins can invite people', { kind: 'info' });
    return;
  }
  S.ui.inviteDraft = '';
  S.ui.errors = {};
  openModal({ type: 'invite' });
};
A.submitInvite = () => {
  const raw = $('#inv-emails').value;
  S.ui.inviteDraft = raw;
  const role = $('#inv-role').value;
  const team = $('#inv-team').value;
  const list = raw
    .split(/[\s,;]+/)
    .map(s => s.trim())
    .filter(Boolean);
  const bad = list.filter(e => !/^\S+@\S+\.\S+$/.test(e));
  if (!list.length) {
    S.ui.errors.invite = 'Enter at least one email address';
    render();
    return;
  }
  if (bad.length) {
    S.ui.errors.invite = `${bad[0]} isn't a valid email address`;
    render();
    return;
  }
  busy('inv-submit', async () => {
    const links = await invite(list, role, team);
    S.ui.modals.pop();
    S.ui.errors = {};
    showLinks(links);
  });
};
/* A fresh one-time link: to join for someone invited, or to choose a new password for a member who is locked out. */
A.newLink = el => {
  const m = mem(el.dataset.id);
  S.ui.pop = null;
  render();
  busy('', async () => {
    const { path, sent } = await api('POST', `/api/members/${m.id}/reset`);
    const what = m.status === 'invited' ? 'invite link' : 'password reset link';
    showLinks([{ email: m.email, path, sent }], sent ? `The ${what} was emailed` : `Send this ${what}`);
  });
};
A.viewProfile = el => go('member', { id: el.dataset.id });
A.assignToMember = el => {
  S.ui.pop = null;
  A.newTask({ dataset: { assignee: el.dataset.id } });
};
A.removeMember = el => {
  const m = mem(el.dataset.id);
  S.ui.pop = null;
  const n = allTasks().filter(t => t.assignee === m.id && t.status !== 'done').length;
  confirmDlg({
    title: `Remove ${m.name}?`,
    body: `${esc(m.name)} will be signed out and lose access to ${esc(D().ws.name)} immediately. This can't be undone.${n ? ` Their <b>${n} open task${n > 1 ? 's' : ''}</b> will become unassigned.` : ''}`,
    ok: 'Remove member',
    danger: true,
    icon: 'user-minus',
    run: () =>
      busy('', async () => {
        await flush();
        await api('DELETE', `/api/members/${m.id}`);
        await poll();
        if (S.ui.route === 'member') go('members');
        else render();
        toast(`Removed ${m.name}`);
      }),
  });
};
IN.memQ = el => {
  S.ui.memQ = el.value;
  render();
};
IN.actWho = el => {
  S.ui.actWho = el.value;
  render();
};

/* files */
IN.fileQ = el => {
  S.ui.fileQ = el.value;
  render();
};
IN.fileType = el => {
  S.ui.fileType = el.value;
  render();
};
IN.fileSort = el => {
  S.ui.fileSort = el.value;
  render();
};
A.renameFile = el => {
  const f = D().files.find(x => x.id === el.dataset.id);
  S.ui.pop = null;
  openModal({
    type: 'prompt',
    title: 'Rename file',
    label: 'File name',
    value: f.name,
    run: v => {
      if (v)
        mutate(() => {
          f.name = v;
          f.type = fileType(v);
        });
    },
  });
};
A.dupFile = el => {
  const f = D().files.find(x => x.id === el.dataset.id);
  S.ui.pop = null;
  const n = { ...f, id: uid('f'), name: f.name.replace(/(\.[^.]+)?$/, ' copy$1'), at: Date.now(), by: D().me };
  mutate(() => {
    D().files.splice(D().files.indexOf(f) + 1, 0, n);
    task(f.task)?.attachments.push(n);
  });
  toast('File duplicated');
};
A.delFile = el => {
  const f = D().files.find(x => x.id === el.dataset.id);
  S.ui.pop = null;
  confirmDlg({
    title: 'Delete file?',
    body: `<b>${esc(f.name)}</b> will be removed from the project${f.task ? ' and its task' : ''}.`,
    ok: 'Delete file',
    danger: true,
    run: () => {
      const snap = snapshot();
      if (
        mutate(() => {
          D().files = D().files.filter(x => x.id !== f.id);
          if (f.task && task(f.task)) task(f.task).attachments = task(f.task).attachments.filter(a => a.id !== f.id);
        })
      )
        toast(`Deleted ${f.name}`, { action: 'Undo', onAction: () => restore(snap) });
    },
  });
};

/* inbox & notifications */
A.selNotif = el => {
  const n = D().notifs.find(x => x.id === el.dataset.id);
  n.read = true;
  S.ui.inboxSel = n.id;
  save();
  render();
};
A.toggleRead = el => {
  const n = D().notifs.find(x => x.id === el.dataset.id);
  n.read = !n.read;
  save();
  render();
};
A.markAllRead = () => {
  const n = D().notifs.filter(x => !x.read).length;
  D().notifs.forEach(x => (x.read = true));
  save();
  render();
  if (n) toast("You're all caught up.");
};
A.toggleUnreadOnly = () => {
  S.ui.inboxUnread = !S.ui.inboxUnread;
  render();
};
A.openNotif = el => {
  const n = D().notifs.find(x => x.id === el.dataset.id);
  n.read = true;
  save();
  if (n.task) A.openTask({ dataset: { id: n.task } });
  else if (n.project) go('project', { id: n.project, tab: 'overview' });
};

/* search & palette */
A.openPalette = () => {
  S.ui.palOpener = focusKey(document.activeElement);
  S.ui.palette = { q: '', mode: 'cmd', scope: 'all', hl: 0 };
  S.ui.pop = null;
  render();
};
A.openSearch = () => {
  S.ui.palOpener = focusKey(document.activeElement);
  S.ui.palette = { q: '', mode: 'search', scope: 'all', hl: 0 };
  S.ui.pop = null;
  S.ui.mnav = false;
  render();
};
A.closePalette = () => {
  S.ui.palette = null;
  render();
};
A.palScope = el => {
  S.ui.palette.scope = el.dataset.v;
  S.ui.palette.hl = 0;
  render();
  $('#pal-in')?.focus();
};
IN.palQ = el => {
  S.ui.palette.q = el.value;
  S.ui.palette.hl = 0;
  render();
};
A.palRun = el => {
  const it = S.ui.palette?._flat?.[+el.dataset.i];
  if (!it) return;
  S.ui.palette = null;
  render();
  it.run();
};
IN.searchQ = el => {
  S.ui.searchQ = el.value;
  render();
};
A.setSearch = el => {
  S.ui.searchQ = el.dataset.q;
  render();
  $('#search-page-q')?.focus();
};

/* workspace, account, prototype controls */
A.signOut = () => signOut().catch(e => toast(e.message, { kind: 'err' }));
A.shortcuts = () => {
  S.ui.pop = null;
  S.ui.palette = null;
  openModal({ type: 'shortcuts' });
};
A.retryOnline = el => {
  el.classList.add('is-loading');
  flush().finally(() => el.classList.remove('is-loading'));
};
A.demoToast = el => {
  const v = el.dataset.v;
  if (v === 'err') toast("Your changes couldn't be saved.", { kind: 'err', action: 'Try again', onAction: () => toast('Saved') });
  else if (v === 'retry') {
    toast('Retrying…', { kind: 'info', ms: 1200 });
    setTimeout(() => toast('Loaded successfully'), 1300);
  } else toast('Moved “Create homepage wireframes” to Review', { action: 'Undo', onAction: () => toast('Undone', { kind: 'info' }) });
};
A.demoConfirm = () =>
  confirmDlg({
    title: 'Archive this project?',
    body: 'The project will be hidden from the sidebar. You can restore it any time.',
    ok: 'Archive project',
    icon: 'archive',
    run: () => toast('This was a preview — nothing was archived', { kind: 'info' }),
  });
A.demoLoad = el => {
  el.classList.add('is-loading');
  setTimeout(() => {
    el.classList.remove('is-loading');
    toast('Loaded');
  }, 1400);
};
A.reloadPage = () => {
  S.ui.loading = true;
  render();
  setTimeout(() => {
    S.ui.loading = false;
    render();
  }, 1400);
};

/* modals */
A.closeModal = () => closeModal();
A.closeModalBg = (el, e) => {
  if (e.target === el) closeModal();
};
A.confirmOk = () => {
  const m = S.ui.modals[S.ui.modals.length - 1];
  if (m.typeName && S.ui.confirmText !== m.typeName) return;
  S.ui.modals.pop();
  S.ui.confirmText = '';
  render();
  m.run && m.run();
};
IN.confirmText = el => {
  S.ui.confirmText = el.value;
  const m = S.ui.modals[S.ui.modals.length - 1];
  const b = $('.modal:last-of-type [data-a="confirmOk"]') || $$('[data-a="confirmOk"]').pop();
  if (b) b.disabled = el.value !== m.typeName;
};
A.promptSubmit = () => {
  const m = S.ui.modals[S.ui.modals.length - 1];
  const v = $('#prompt-in').value.trim();
  S.ui.modals.pop();
  render();
  m.run(v);
};
IN.noop = () => {};

/* settings */
IN.prefToggle = el => {
  S.prefs[el.dataset.k] = el.checked;
  save();
};
IN.npToggle = el => {
  D().notifPrefs[el.dataset.k] = el.checked;
  save();
  render(); // email depends on the switch before it
  toast('Notification preferences saved', { ms: 1500 });
};
IN.prefSel = el => {
  const k = el.dataset.k;
  S.prefs[k] = k === 'weekStart' ? +el.value : el.value;
  save();
  render();
  toast('Preference saved', { ms: 1500 });
};
A.wsColor = el => {
  D().ws.c = el.dataset.v;
  save();
  render();
};
A.saveWorkspace = () => {
  const n = $('#ws-name').value.trim();
  if (!n) {
    toast("Workspace name can't be empty", { kind: 'err' });
    return;
  }
  mutate(() => (D().ws.name = n));
  toast('Workspace settings saved');
};
A.addHoliday = () => {
  const date = $('#hol-date').value;
  const name = $('#hol-name').value.trim();
  const { ws } = D();
  if (!isDate(date)) return toast('Choose a date', { kind: 'err' });
  if (ws.holidays.some(h => h.date === date)) return toast('That day is already a holiday', { kind: 'err' });
  mutate(() => (ws.holidays = [...ws.holidays, { date, name }].sort((a, b) => a.date.localeCompare(b.date))));
  $('#hol-date').value = $('#hol-name').value = '';
  $('#hol-date').focus();
};
A.delHoliday = el => mutate(() => (D().ws.holidays = D().ws.holidays.filter(h => h.date !== el.dataset.v)));
A.avColor = el => {
  me().c = el.dataset.v;
  save();
  render();
};
A.saveProfile = () => {
  const n = $('#pf-name').value.trim();
  if (!n) {
    S.ui.errors.pname2 = 'Enter your name';
    render();
    return;
  }
  S.ui.errors.pname2 = null;
  const tt = $('#pf-title').value.trim();
  mutate(() => Object.assign(me(), { name: n, title: tt }));
  toast('Profile updated');
};
IN.pwStrength = el => {
  S.ui.pwNew = el.value;
  const m = el.parentElement.querySelector('.row .strength')?.parentElement;
  const tmp = document.createElement('div');
  tmp.innerHTML = strengthMeter(el.value);
  if (m) m.replaceWith(tmp.firstElementChild || document.createTextNode(''));
  else if (tmp.firstElementChild) el.after(tmp.firstElementChild);
};
A.savePassword = () => {
  const e = (S.ui.errors = {});
  const cur = $('#pw-cur').value,
    nw = $('#pw-new').value,
    cf = $('#pw-conf').value;
  S.ui.pwDone = false;
  if (!cur) e.pwCur = 'Enter your current password';
  if (nw.length < 10 || !/[0-9\W]/.test(nw)) e.pwNew = 'Use at least 10 characters, including a number or symbol';
  if (nw !== cf) e.pwConf = "Passwords don't match";
  if (Object.keys(e).length) {
    render();
    return;
  }
  busy('pw-save', async () => {
    await api('POST', '/api/auth/password', { current: cur, password: nw });
    S.ui.pwDone = true;
    S.ui.pwNew = '';
    S.ui.account = null;
    render();
    toast('Password updated');
  });
};
/* Sessions and API keys live outside the workspace data: they are fetched when their settings page opens. */
export async function reloadAccount() {
  S.ui.account = await api('GET', '/api/account');
  render();
}
A.revokeSession = el =>
  busy('', async () => {
    await api('DELETE', `/api/sessions/${el.dataset.id}`);
    await reloadAccount();
    toast('Session signed out');
  });
A.createKey = () => {
  const name = $('#key-name').value.trim();
  if (!name) return $('#key-name').focus();
  busy('key-create', async () => {
    S.ui.newKey = (await api('POST', '/api/keys', { name, readonly: !!$('#key-access').value, days: +$('#key-days').value || null })).key;
    $('#key-name').value = '';
    await reloadAccount();
  });
};
A.revokeKey = el => {
  const k = S.ui.account.keys.find(x => x.id === el.dataset.id);
  confirmDlg({
    title: `Revoke “${k.name}”?`,
    body: 'Scripts and AI clients that use this key stop working immediately.',
    ok: 'Revoke key',
    danger: true,
    icon: 'key-round',
    run: () =>
      busy('', async () => {
        await api('DELETE', `/api/keys/${k.id}`);
        S.ui.newKey = null;
        await reloadAccount();
        toast('Key revoked');
      }),
  });
};
/* webhook and calendar feed */
A.saveHook = () =>
  busy('hook-save', async () => {
    await api('POST', '/api/webhook', { url: $('#hook-url').value.trim() });
    await reloadAccount();
    toast('Webhook saved. A test message was sent');
  });
A.delHook = () =>
  busy('', async () => {
    await api('DELETE', '/api/webhook');
    await reloadAccount();
    toast('Webhook removed');
  });
A.testMail = () =>
  busy('mail-test', async () => {
    try {
      await api('POST', '/api/mail/test', {});
      toast(`Test message sent to ${me().email}`);
    } finally {
      await reloadAccount();
    }
  });
A.newCalendar = () =>
  busy('cal-new', async () => {
    S.ui.calUrl = location.origin + (await api('POST', '/api/calendar', {})).path;
    await reloadAccount();
  });
A.delCalendar = () =>
  busy('', async () => {
    await api('DELETE', '/api/calendar');
    S.ui.calUrl = null;
    await reloadAccount();
    toast('Calendar feed turned off');
  });

/* GitHub */
A.newGithub = () =>
  busy('gh-new', async () => {
    S.ui.ghSecret = (await api('POST', '/api/github/secret', {})).secret;
    await reloadAccount();
  });
A.delGithub = () =>
  busy('', async () => {
    await api('DELETE', '/api/github/secret');
    S.ui.ghSecret = null;
    await reloadAccount();
    toast('GitHub disconnected');
  });

/* import from Kaneo */
async function runImport(apply) {
  const k = S.ui.kaneo;
  const result = await api('POST', '/api/import/kaneo', { url: k.url, key: k.key, map: k.map, apply, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (S.ui.kaneo !== k) return; // they left the page
  k.result = { ...result, applied: apply };
  k.cols = [...new Set([...k.cols, ...result.unmatched])];
  if (apply) k.key = '';
  render();
}
A.kaneoPreview = () => {
  S.ui.kaneo = { map: {}, cols: [], ...S.ui.kaneo, url: $('#kn-url').value.trim(), key: $('#kn-key').value.trim() };
  busy('kn-preview', () => runImport(false));
};
IN.kaneoMap = el => {
  const k = S.ui.kaneo;
  if (el.value) k.map[k.cols[el.dataset.i]] = el.value;
  else delete k.map[k.cols[el.dataset.i]];
};
A.kaneoImport = () =>
  busy('kn-import', async () => {
    await runImport(true);
    await poll();
    render();
  });

/* two-factor sign-in */
A.totpStart = () =>
  busy('tf-start', async () => {
    const [{ default: qrcode }, s] = await Promise.all([import('qrcode-generator'), api('POST', '/api/totp/new', {})]);
    const q = qrcode(0, 'M');
    q.addData(s.uri);
    q.make();
    S.ui.totp = { ...s, qr: q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) };
    render();
    $('#tf-pw')?.focus();
  });
A.totpOn = () =>
  busy('tf-on', async () => {
    const { codes } = await api('POST', '/api/totp', { secret: S.ui.totp.secret, password: $('#tf-pw').value, code: $('#tf-code').value });
    S.ui.totp = { codes };
    await reloadAccount();
  });
A.totpOff = () =>
  busy('tf-off', async () => {
    await api('POST', '/api/totp/off', { password: $('#tf-pw').value, code: $('#tf-code').value });
    await reloadAccount();
    toast('Two-factor sign-in is off');
  });
A.totpDone = () => {
  S.ui.totp = null;
  render();
};
A.resetTotp = el => {
  const m = mem(el.dataset.id);
  S.ui.pop = null;
  confirmDlg({
    title: `Turn off two-factor sign-in for ${m.name}?`,
    body: 'Do this only if they lost their phone and their recovery codes, and you are sure it is them asking. Their password alone will then sign them in.',
    ok: 'Turn it off',
    danger: true,
    icon: 'shield',
    run: () =>
      busy('', async () => {
        await api('DELETE', `/api/members/${m.id}/totp`);
        await poll();
        toast(`Two-factor sign-in is off for ${m.name}`);
      }),
  });
};
A.revokeAll = () =>
  confirmDlg({
    title: 'Sign out of all other sessions?',
    body: "You'll stay signed in on this device. Other devices will need to sign in again.",
    ok: 'Sign out others',
    danger: true,
    icon: 'log-out',
    run: () =>
      busy('', async () => {
        await api('DELETE', '/api/sessions/others');
        await reloadAccount();
        toast('Signed out of other sessions');
      }),
  });

/* auth */
A.auth = el => {
  S.ui.auth = el.dataset.v;
  S.ui.cred = null;
  S.ui.errors = {};
  S.ui.pwNew = '';
  render();
  setTimeout(() => $('.auth input')?.focus(), 20);
};
A.toggleShowPw = () => {
  const v = $('#l-pw')?.value;
  S.ui.showPw = !S.ui.showPw;
  render();
  const i = $('#l-pw');
  if (i) {
    i.value = v;
    i.focus();
  }
};
export const EMAIL_RE = /^\S+@\S+\.\S+$/;
/* Opens what the address bar points to: #task/KEY, #project/KEY, #file/ID or a page name. */
export function openHash() {
  let kind, key, tab, page;
  try {
    [kind, key, tab, page] = location.hash.slice(1).split('/').map(decodeURIComponent);
  } catch {
    kind = 'broken'; // a stray % in the address: no page has this name, so it ends in the message below
  }
  if (!kind) return false;
  S.ui.modals = [];
  S.ui.palette = null;
  if (S.ui.drawerFull) {
    S.ui.drawer = S.ui.subOpen = null; // it covers the page the address points to
    S.ui.drawerFull = false;
  }
  const here = { replace: true }; // the browser already made the history entry
  const byKey = x => x.key.toLowerCase() === key?.toLowerCase();
  const t = kind === 'task' && D().tasks.find(byKey);
  const p = kind === 'project' && D().projects.find(byKey);
  const f = kind === 'file' && D().files.find(x => x.id === key);
  if (t || f) {
    go('project', { id: (t || f).project, tab: t ? S.prefs.defaultTab || 'board' : 'files' }, here);
    if (t) A.openTask({ dataset: { id: t.id } });
    else A.previewFile({ dataset: { id: f.id } });
  } else if (p) go('project', { id: p.id, tab: tab || S.prefs.defaultTab || 'board', ...(page && { page }) }, here);
  else if (kind === 'settings') go(kind, key ? { sec: key } : {}, here);
  else if (key ? ['member', 'team'].includes(kind) : Object.hasOwn(ROUTE_NAMES, kind)) go(kind, key ? { id: key } : {}, here);
  else {
    go(S.prefs.home || 'home', {}, here);
    toast("That link doesn't exist, or you don't have access to it.", { kind: 'err' });
  }
  return true;
}
/* /oauth/authorize: an app such as claude.ai asks to use MCP as this person. */
const consentQuery = () => Object.fromEntries(new URLSearchParams(location.search));
async function askConsent() {
  S.ui.auth = 'consent';
  try {
    S.ui.consent = await api('POST', '/api/oauth/authorize', { query: consentQuery() });
  } catch (e) {
    S.ui.consent = { error: e.message };
  }
  render();
}
const consent = allow =>
  busy(allow ? 'oa-yes' : 'oa-no', async () => {
    const { to } = await api('POST', '/api/oauth/authorize', { query: consentQuery(), allow, readonly: !!$('#oa-ro')?.checked });
    location.href = to;
  });
A.consentYes = () => consent(true);
A.consentNo = () => consent(false);
export async function enterApp(msg) {
  if (location.pathname === '/oauth/authorize') return askConsent();
  await load();
  // Reminders go out in the person's own morning.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && me().tz !== tz) {
    me().tz = tz;
    save();
  }
  S.ui.auth = null;
  S.ui.errors = {};
  if (!openHash()) go(S.prefs.home || 'home', {}, { replace: true });
  if (!enterApp.on) startPolling();
  enterApp.on = true;
  if (msg) toast(msg);
}
A.doLogin = () => {
  const e = (S.ui.errors = {});
  const em = $('#l-email').value.trim(),
    pw = $('#l-pw').value;
  S.ui.af.email = em;
  if (!em) e.email = 'Enter your email address';
  else if (!EMAIL_RE.test(em)) e.email = 'Enter a valid email, like name@company.com';
  if (!pw) e.pw = 'Enter your password';
  if (Object.keys(e).length) {
    render();
    (e.email ? $('#l-email') : $('#l-pw'))?.focus();
    if (!e.email) $('#l-pw').value = pw;
    return;
  }
  const cred = { email: em, password: pw, remember: $('#l-rem').checked };
  busy('login-btn', async () => {
    let r;
    try {
      r = await api('POST', '/api/auth/login', cred);
    } catch (err) {
      e.login = err.message;
      render();
      $('#l-pw').focus();
      return;
    }
    if (!r.totp) return enterApp(`Signed in as ${em}`);
    S.ui.cred = cred; // kept until the code is accepted or they go back
    S.ui.auth = 'code';
    render();
    $('#l-code').focus();
  });
};
A.doForgot = () => {
  const email = $('#fg-email').value.trim();
  S.ui.af.email = email;
  S.ui.errors = EMAIL_RE.test(email) ? {} : { email: 'Enter a valid email, like name@company.com' };
  if (S.ui.errors.email) {
    render();
    return $('#fg-email').focus();
  }
  busy('forgot-btn', async () => {
    try {
      await api('POST', '/api/auth/forgot', { email });
      S.ui.auth = 'mailed';
    } catch (err) {
      S.ui.errors = { login: err.message };
    }
    render();
  });
};
A.doCode = () => {
  const code = $('#l-code').value.trim();
  if (!code) return $('#l-code').focus();
  busy('code-btn', async () => {
    try {
      await api('POST', '/api/auth/login', { ...S.ui.cred, code });
    } catch (err) {
      S.ui.errors = { login: err.message };
      render();
      $('#l-code').focus();
      return;
    }
    const { email } = S.ui.cred;
    S.ui.cred = null;
    await enterApp(`Signed in as ${email}`);
  });
};
/* First run: the setup link from the server log creates the owner. */
A.doSetup = () => {
  const e = (S.ui.errors = {});
  const name = $('#s-name').value.trim(),
    email = $('#s-email').value.trim(),
    password = $('#s-pw').value;
  Object.assign(S.ui.af, { name, email });
  if (!name) e.name = 'Enter your name';
  if (!EMAIL_RE.test(email)) e.email = 'Enter a valid email, like name@company.com';
  if (password.length < 10 || !/[0-9\W]/.test(password)) e.pw = 'Use at least 10 characters, including a number or symbol';
  if (Object.keys(e).length) return render();
  busy('setup-btn', async () => {
    await api('POST', '/api/auth/setup', { code: S.ui.link, name, email, password });
    S.ui.pwNew = '';
    await enterApp();
    S.ui.auth = 'onboarding';
    S.ui.onb = 0;
    render();
  });
};
/* Invite and password reset links: choose a password and sign in. */
A.doJoin = () => {
  const e = (S.ui.errors = {});
  const name = $('#s-name')?.value.trim(),
    password = $('#r-pw').value;
  if (name != null) S.ui.linkInfo.name = name;
  if (name === '') e.name = 'Enter your name';
  if (password.length < 10 || !/[0-9\W]/.test(password)) e.pw = 'Use at least 10 characters, including a number or symbol';
  if (password !== $('#r-pw2').value) e.pw2 = "Passwords don't match";
  if (Object.keys(e).length) return render();
  busy('join-btn', async () => {
    const r = await api('POST', '/api/auth/join', { token: S.ui.link, name, password });
    S.ui.pwNew = '';
    if (r.totp) {
      S.ui.af = { email: S.ui.linkInfo.email, name: '' };
      S.ui.auth = 'login';
      render();
      toast('Password saved. Sign in with it and a code from your app.');
      return;
    }
    await enterApp(`Welcome to ${S.ui.linkInfo.workspace}`);
  });
};

/* onboarding */
A.onbSet = el => {
  S.ui.onbData[el.dataset.k] = el.dataset.v;
  if (el.dataset.k === 'use')
    S.ui.onbData.tmpl = { product: 'product', design: 'design', marketing: 'mkt', engineering: 'software', personal: 'personal' }[el.dataset.v] || 'web';
  if (el.dataset.k === 'tmpl' || el.dataset.k === 'use') {
    const t = TEMPLATES.find(x => x.id === S.ui.onbData.tmpl);
    if (t && !S.ui.onbData.projTouched) S.ui.onbData.proj = t.name === 'Website' ? 'Website Launch' : t.name;
  }
  render();
};
IN.onbWs = el => {
  const o = S.ui.onbData;
  o.ws = el.value;
  if (S.ui.errors.ws && el.value.trim()) S.ui.errors.ws = null;
  render();
};
IN.onbProj = el => {
  S.ui.onbData.proj = el.value;
  S.ui.onbData.projTouched = true;
};
IN.onbInv = el => {
  S.ui.onbData.invites[+el.dataset.i] = el.value.trim();
};
A.onbBack = () => {
  S.ui.onb = Math.max(0, S.ui.onb - 1);
  render();
};
A.onbNext = el => {
  const o = S.ui.onbData;
  if (S.ui.onb === 1 && !o.ws.trim()) {
    S.ui.errors.ws = 'Name your workspace to continue';
    render();
    $('#o-ws')?.focus();
    return;
  }
  if (S.ui.onb === 3 && !o.proj.trim()) {
    toast('Give your project a name', { kind: 'err' });
    return;
  }
  if (S.ui.onb === 4 && el.dataset.skip) o.invites = [];
  if (S.ui.onb === 4 && !el.dataset.skip) {
    const bad = o.invites.filter(x => x && !EMAIL_RE.test(x));
    if (bad.length) {
      toast(`${bad[0]} isn't a valid email address`, { kind: 'err' });
      return;
    }
  }
  S.ui.onb++;
  render();
  setTimeout(() => $('.auth input')?.focus(), 20);
};
A.onbExit = () => {
  S.ui.auth = null;
  render();
};
A.onbFinish = () => {
  const o = S.ui.onbData;
  let p;
  mutate(() => {
    if (o.ws.trim()) D().ws.name = o.ws.trim();
    S.prefs.defaultTab = { kanban: 'board', list: 'list', timeline: 'timeline', table: 'table' }[o.team] || 'board';
    const tm = TEMPLATES.find(t => t.id === o.tmpl) || TEMPLATES[2];
    p = createProject(
      {
        name: o.proj.trim() || tm.name,
        icon: tm.icon === 'file' ? 'folder' : tm.icon,
        color: 'indigo',
        team: me().team,
        lead: D().me,
        desc: `Created during setup from the ${tm.name} template.`,
      },
      tm.id,
    );
  });
  S.ui.auth = null;
  go('project', { id: p.id, tab: S.prefs.defaultTab });
  toast(`Welcome to ${D().ws.name}`);
  const emails = o.invites.filter(Boolean);
  if (emails.length) busy('', async () => showLinks(await invite(emails, 'Member', '')));
};
