/* ---------- store ---------- */
import { TODAY, diffD, fmtDate, iso, parse } from './utils.js';
import { PCOLORS, colOf, fieldValue } from './constants.js';

export { save } from './sync.js';

export const DEFAULT_PREFS = {
  theme: 'system',
  accent: 'indigo',
  side: 'comfortable',
  density: 'comfortable',
  weekStart: 1,
  dateFmt: 'MMM d',
  lang: 'English (US)',
  tz: '(GMT-07:00) Pacific Time',
  motion: 'system',
  home: 'home',
  openTasks: 'drawer',
};
export const S = {
  data: null, // filled by sync.load() after sign-in
  prefs: { ...DEFAULT_PREFS },
  views: {},
  ui: {
    fx: {},
    auth: null,
    authStep: 'login',
    onb: 0,
    onbData: { use: 'product', team: 'kanban', size: '2-10', ws: '', proj: 'Website Launch', tmpl: 'web', invites: [] },
    route: 'home',
    params: {},
    collapsed: false,
    mnav: false,
    expanded: {},
    drawer: null,
    drawerFull: false,
    drawerTab: 'comments',
    modals: [],
    pop: null,
    palette: null,
    loading: false,
    offline: false,
    sel: new Set(),
    composer: null,
    editCell: null,
    openTasks: {},
    collapsedGroups: {},
    calDate: iso(TODAY),
    calMode: 'month',
    fileView: 'grid',
    projView: 'grid',
    homeTab: 'upcoming',
    inboxCat: 'all',
    inboxUnread: false,
    inboxSel: null,
    notifFilter: 'all',
    settings: 'appearance',
    searchQ: '',
    searchCat: 'all',
    myView: 'list',
    membersTab: 'members',
    collapsedCols: {},
    errors: {},
    drafts: {},
  },
};
/* ---------- lookups ---------- */
export const D = () => S.data;
export const me = () => D().members.find(m => m.id === D().me);
export const mem = id => D().members.find(m => m.id === id) || D().former.find(m => m.id === id);
export const proj = id => D().projects.find(p => p.id === id);
/* The address of a page, as in #project/WEB/board. openHash() reads it back. */
export function hashFor(route, p = {}) {
  const at = route === 'project' ? [proj(p.id)?.key || p.id, p.tab || S.prefs.defaultTab || 'board', p.page] : [route === 'settings' ? p.sec : p.id];
  return '#' + [route, ...at].filter(Boolean).map(encodeURIComponent).join('/');
}
export const task = id => D().tasks.find(t => t.id === id);
export const openBlockers = t => (t && t.status !== 'done' ? t.deps.map(task).filter(dep => dep && dep.status !== 'done') : []);
export const label = id => D().labels.find(l => l.id === id);
export const pColor = p => PCOLORS[p?.color] || PCOLORS.slate;
export const colOfTask = t => colOf(proj(t.project), t);
/* What choosing a column sets on a task. In a project without its own columns, the status says it all. */
export const colPatch = (p, c) => (p?.columns.length ? { status: c.status, col: c.id } : { status: c.status });
/* Phases in order, and the one a task is in. Those that were milestones may have no start. */
export const phaseStart = f => f.start || f.end;
export const byPhase = (a, b) => phaseStart(a).localeCompare(phaseStart(b)) || a.end.localeCompare(b.end);
export const phasesOf = p => [...(p?.phases || [])].sort(byPhase);
export const phaseDates = f => (f.start ? fmtDate(f.start) + ' – ' : '') + fmtDate(f.end);
export function phaseProgress(p, f) {
  const ts = tasksOf(p.id).filter(t => t.phase === f.id);
  const done = ts.filter(t => t.status === 'done').length;
  return { done, total: ts.length, pct: ts.length ? Math.round((done / ts.length) * 100) : 0 };
}
export const phaseOf = t => proj(t.project)?.phases.find(m => m.id === t.phase);
export const fieldVal = (t, f) => fieldValue(f, t.custom[f.id] ?? null) ?? null;
export function projectFromKey(key) {
  if (!key) return null;
  if (key.startsWith('p:')) return key.slice(2);
  if (key.startsWith('pf:')) return key.slice(key.indexOf(':', 3) + 1);
  if (key.startsWith('sv:')) return D().savedViews.find(v => v.id === key.slice(3))?.project;
  return null;
}
export const visibleProjects = () =>
  D()
    .projOrder.map(proj)
    .filter(Boolean)
    .filter(p => !p.archived);
/* The server only sends projects this person may open. */
export const canSee = p => !!p;
export const tasksOf = pid => D().tasks.filter(t => t.project === pid && !t.archived);
export const allTasks = () => D().tasks.filter(t => !t.archived && canSee(proj(t.project)));
export const isOver = t => t.due && t.status !== 'done' && diffD(parse(t.due), TODAY) < 0;
export const timesOf = tid => D().times.filter(e => e.task === tid);
/* The workspace's holidays, for the functions in workdays.js. */
export const daysOff = () => new Set(D().ws.holidays.map(h => h.date));
export const minsOf = tid => timesOf(tid).reduce((n, e) => n + e.mins, 0);
export const commentsOf = tid => D().comments.filter(c => c.task === tid);
export function progressOf(pid) {
  const ts = tasksOf(pid);
  if (!ts.length) return 0;
  return Math.round((ts.filter(t => t.status === 'done').length / ts.length) * 100);
}
/* The tasks that are "Part of" this one. Archived ones count only if they were finished.
   shortcut: looks through every task for each parent shown; index by parent if big workspaces get slow. */
export const childrenOf = t =>
  D().tasks.filter(x => x.rels.length && (!x.archived || x.status === 'done') && x.rels.some(r => r.type === 'part' && r.task === t.id));
/* What a task is made of, checklist and child tasks together. */
export function stepsOf(t) {
  const all = [...t.subtasks.map(s => s.done), ...childrenOf(t).map(x => x.status === 'done')];
  const done = all.filter(Boolean).length;
  return { done, total: all.length, pct: all.length ? Math.round((done / all.length) * 100) : 0 };
}
export function taskProg(t) {
  if (t.status === 'done') return 100;
  const steps = stepsOf(t);
  if (steps.total) return steps.pct;
  return { backlog: 0, todo: 5, progress: 45, review: 80 }[t.status] || 0;
}

/* ---------- teams ---------- */
export const NO_TEAM = { id: '', name: 'No team', icon: 'users', c: '#8A867E', desc: '' };
export const teamsList = () => D().teams;
export function team(id) {
  return teamsList().find(t => t.id === id) || null;
}
export const TM = new Proxy({}, { get: (_, k) => team(k) || NO_TEAM });
