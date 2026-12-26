/* ---------- filter engine ---------- */
import { DAY, TODAY, diffD, esc, parse } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { FTYPES, PR, PRIOS, colOf, colsOf } from '../core/constants.js';
import {
  D,
  S,
  canSee,
  colPatch,
  byPhase,
  fieldVal,
  isOver,
  mem,
  phaseDates,
  phaseOf,
  phaseProgress,
  phaseStart,
  phasesOf,
  pColor,
  proj,
  projectFromKey,
  visibleProjects,
} from '../core/store.js';
import { av, fieldText, labelDot, prIcon, stIcon } from '../ui/helpers.js';

export const FIELDS = {
  status: { name: 'Status', icon: 'circle-dot', opts: p => colsOf(p).map(c => ({ id: c.id, name: c.name, html: stIcon(c.status) })) },
  assignee: {
    name: 'Assignee',
    icon: 'user',
    opts: () => [
      { id: 'none', name: 'Unassigned', html: av(null, 'sm', false) },
      ...D().members.map(m => ({ id: m.id, name: m.name + (m.id === D().me ? ' (you)' : ''), html: av(m.id, 'sm', false) })),
    ],
  },
  priority: { name: 'Priority', icon: 'signal-high', opts: () => PRIOS.map(p => ({ id: p.id, name: p.name, html: prIcon(p.id) })) },
  due: {
    name: 'Due date',
    icon: 'calendar',
    opts: () => [
      { id: 'overdue', name: 'Overdue' },
      { id: 'today', name: 'Today' },
      { id: 'week', name: 'Next 7 days' },
      { id: 'later', name: 'Later' },
      { id: 'nodate', name: 'No due date' },
    ],
  },
  project: {
    name: 'Project',
    icon: 'folder',
    opts: () =>
      visibleProjects()
        .filter(canSee)
        .map(p => ({ id: p.id, name: p.name, html: `<span class="pdot" style="--c:${pColor(p)}"></span>` })),
  },
  labels: { name: 'Labels', icon: 'tag', opts: () => D().labels.map(l => ({ id: l.id, name: l.name, html: labelDot(l) })) },
  created: {
    name: 'Created date',
    icon: 'calendar-plus',
    opts: () => [
      { id: '1', name: 'Last 24 hours' },
      { id: '7', name: 'Last 7 days' },
      { id: '30', name: 'Last 30 days' },
    ],
  },
  updated: {
    name: 'Updated date',
    icon: 'history',
    opts: () => [
      { id: '1', name: 'Last 24 hours' },
      { id: '7', name: 'Last 7 days' },
      { id: '30', name: 'Last 30 days' },
    ],
  },
};
const EMPTY = { id: 'none', name: 'Empty' };
const PHASE_FIELD = {
  name: 'Phase',
  icon: 'layers',
  opts: p => [...phasesOf(p).map(m => ({ id: m.id, name: m.name, html: ic('layers', 14) })), { id: 'none', name: 'No phase' }],
};
const customOpts = f =>
  FTYPES[f.type].options
    ? [...f.options, EMPTY]
    : f.type === 'person'
      ? FIELDS.assignee.opts().map(o => (o.id === 'none' ? { ...o, name: 'Empty' } : o))
      : f.type === 'check'
        ? [{ id: 'any', name: 'Ticked' }, { id: 'none', name: 'Not ticked' }] // prettier-ignore
        : [{ id: 'any', name: 'Has a value' }, EMPTY];
/* What a project's views can filter on. Its own fields have the key `cf:<id>`. */
export const filterFields = p => ({
  ...FIELDS,
  ...(p?.phases.length && { phase: PHASE_FIELD }),
  ...Object.fromEntries((p?.fields || []).map(f => ['cf:' + f.id, { name: esc(f.name), icon: FTYPES[f.type].icon, opts: () => customOpts(f) }])),
});
/* A filter can outlive its field. It then lets every task through. */
export const filterField = (p, f) => filterFields(p)[f] || { name: 'Deleted field', icon: 'circle-help', opts: () => [] };
const customField = (p, key) => key.startsWith('cf:') && p?.fields.find(f => 'cf:' + f.id === key);
export function projectFilterKey(id, tab = 'board') {
  if (tab.startsWith('v:')) return 'sv:' + tab.slice(2);
  // Board keeps the filters from before project tabs had separate filters.
  if (tab === 'board') return 'p:' + id;
  if (['list', 'table', 'timeline', 'calendar'].includes(tab)) return `pf:${tab}:${id}`;
  return null;
}

export function viewOf(key) {
  if (!S.views[key])
    S.views[key] = {
      filters: [],
      sort: { f: 'manual', dir: 1 },
      group: proj(projectFromKey(key))?.phases.length ? 'phase' : 'status',
      q: '',
      hidden: ['start', 'created', 'deps'],
      colW: {},
      showDone: true,
    };
  return S.views[key];
}
/* In a project (`p`) the status of a task is its board column; across projects it is one of the five statuses. */
export function matchF(t, f, p) {
  if (!f.v || !f.v.length) return true;
  let hit;
  if (f.f.startsWith('cf:')) {
    const F = customField(p, f.f);
    if (!F) return true;
    const v = fieldVal(t, F);
    const ids = v === null ? ['none'] : FTYPES[F.type].options || F.type === 'person' ? [v].flat() : ['any'];
    hit = f.v.some(x => ids.includes(x));
  } else if (f.f === 'phase') hit = f.v.includes(phaseOf(t)?.id || 'none');
  else if (f.f === 'status') hit = f.v.includes(colOf(p, t).id);
  else if (f.f === 'labels') hit = f.v.some(v => t.labels.includes(v));
  else if (f.f === 'assignee') hit = f.v.includes(t.assignee || 'none');
  else if (f.f === 'due') {
    hit = f.v.some(v => {
      if (v === 'nodate') return !t.due;
      if (!t.due) return false;
      const n = diffD(parse(t.due), TODAY);
      return v === 'overdue' ? isOver(t) : v === 'today' ? n === 0 : v === 'week' ? n >= 0 && n <= 7 : n > 7;
    });
  } else if (f.f === 'created' || f.f === 'updated') {
    const ts = f.f === 'created' ? t.created : t.updated;
    hit = f.v.some(v => Date.now() - ts <= +v * DAY);
  } else hit = f.v.includes(t[f.f]);
  return f.op === 'not' ? !hit : hit;
}
export function applyView(ts, v, p, { filters, q: query } = v) {
  let out = ts.filter(t => filters.every(f => matchF(t, f, p)));
  if (query) {
    const q = query.toLowerCase();
    out = out.filter(t => t.title.toLowerCase().includes(q) || t.key.toLowerCase().includes(q));
  }
  return sortTasks(out, v.sort, p);
}
export function sortTasks(ts, s, p) {
  const d = s.dir || 1;
  const a = [...ts];
  const F = customField(p, s.f);
  // Empty values go last. A pick-one field sorts in the order of its options.
  const rank = v => (F.type === 'select' ? F.options.findIndex(o => o.id === v) : F.type === 'number' ? v : String(fieldText(F, v)).toLowerCase());
  const key =
    (F && (t => (fieldVal(t, F) === null ? (['select', 'number'].includes(F.type) ? Infinity : '\uffff') : rank(fieldVal(t, F))))) ||
    {
      manual: t => t.order,
      title: t => t.title.toLowerCase(),
      due: t => t.due || '9999',
      start: t => t.start || '9999',
      priority: t => -PR[t.priority || 'none'].w,
      status: t => colsOf(p).indexOf(colOf(p, t)),
      assignee: t => mem(t.assignee)?.name || 'zzz',
      created: t => -t.created,
      updated: t => -t.updated,
      estimate: t => t.estimate || 'zzz',
      phase: t => (phaseOf(t) ? phaseStart(phaseOf(t)) : '9999'),
      project: t => proj(t.project)?.name,
    }[s.f] ||
    (t => t.order);
  return a.sort((x, y) => {
    const a = key(x),
      b = key(y);
    return (a > b ? 1 : a < b ? -1 : 0) * d;
  });
}
const phaseNote = (p, f) => {
  const { done, total } = phaseProgress(p, f);
  return phaseDates(f) + (total ? ` · ${done} of ${total} done` : '');
};
export function groupTasks(ts, g, p) {
  if (g === 'none') return [{ key: 'all', name: 'All tasks', html: '', tasks: ts }];
  let groups;
  if (g === 'status') groups = colsOf(p).map(c => ({ key: c.id, name: c.name, html: stIcon(c.status), set: colPatch(p, c) }));
  else if (g === 'priority') groups = PRIOS.map(p => ({ key: p.id, name: p.name, html: prIcon(p.id), set: { priority: p.id } }));
  else if (g === 'assignee')
    groups = [
      ...D().members.map(m => ({ key: m.id, name: m.name, html: av(m.id, 'sm', false), set: { assignee: m.id } })),
      { key: 'none', name: 'Unassigned', html: av(null, 'sm', false), set: { assignee: null } },
    ];
  else if (g === 'project')
    groups = visibleProjects()
      .filter(canSee)
      .map(p => ({ key: p.id, name: p.name, html: `<span class="pdot" style="--c:${pColor(p)}"></span>`, set: { project: p.id } }));
  else if (g === 'phase')
    groups = [
      ...(p ? [p] : D().projects)
        .flatMap(q =>
          phasesOf(q).map(f => ({
            key: f.id,
            phase: f,
            project: q,
            name: p ? f.name : `${f.name} · ${q.name}`,
            html: ic('layers', 14),
            note: phaseNote(q, f),
            set: { phase: f.id },
          })),
        )
        .sort((a, b) => byPhase(a.phase, b.phase)),
      { key: 'none', name: 'No phase', html: ic('minus', 14), set: { phase: null } },
    ];
  else if (g === 'due')
    groups = [
      { key: 'overdue', name: 'Overdue' },
      { key: 'today', name: 'Today' },
      { key: 'week', name: 'Next 7 days' },
      { key: 'later', name: 'Later' },
      { key: 'nodate', name: 'No due date' },
    ].map(x => ({ ...x, html: ic('calendar', 14) }));
  groups.forEach(G => {
    G.tasks = ts.filter(t => {
      if (g === 'status') return colOf(p, t).id === G.key;
      if (g === 'assignee') return (t.assignee || 'none') === G.key;
      if (g === 'phase') return phaseOf(t) === G.phase; // ids repeat across projects
      if (g === 'due') return matchF(t, { f: 'due', op: 'is', v: [G.key] });
      return t[g] === G.key;
    });
  });
  return g === 'status' || g === 'priority' ? groups : groups.filter(G => G.tasks.length || (p && G.phase)); // an empty phase can take tasks
}
export function filterChips(key) {
  const v = viewOf(key);
  if (!v.filters.length) return '';
  const chips = v.filters
    .map((f, i) => {
      const p = proj(projectFromKey(key));
      const F = filterField(p, f.f);
      const opts = F.opts(p);
      const names = f.v.map(id => opts.find(o => o.id === id)?.name || 'Deleted');
      const val = names.length ? (names.length > 2 ? `${names.length} selected` : names.join(', ')) : 'any';
      return `${i ? '<span>and</span>' : ''}<span class="chip"><button data-a="pop" data-pop="fvals" data-key="${key}" data-i="${i}" style="display:inline-flex;gap:var(--space-075);align-items:center">${ic(F.icon, 12)}<b>${F.name}</b> ${f.op === 'not' ? 'is not' : 'is'} <span>${esc(val)}</span></button><button class="ibtn" data-a="rmFilter" data-key="${key}" data-i="${i}" aria-label="Remove filter">${ic('x', 12)}</button></span>`;
    })
    .join('');
  return `<div class="chipsbar">${ic('list-filter', 13)}${chips}<button class="btn btn-sm btn-ghost" data-a="pop" data-pop="filter" data-key="${key}">${ic('plus', 12)}Add</button><span class="sp"></span><button class="btn btn-sm btn-ghost" data-a="clearFilters" data-key="${key}">Clear all</button></div>`;
}
/* The menu for what a view can do beyond search, filter and sort. `on` counts the settings that differ from the default. */
export const optionsBtn = (pop, key, on) =>
  `<button class="btn btn-ghost ${on ? 'on' : ''}" data-a="pop" data-pop="${pop}" data-key="${key}">${ic('sliders-horizontal', 14)}Options${on ? ` <span class="badge accent" style="height:16px;padding:0 var(--space-075)">${on}</span>` : ''}</button>`;
export function viewToolbar(key, opt = {}) {
  const v = viewOf(key);
  const filterKey = opt.filterKey || key;
  const { filters, q } = viewOf(filterKey);
  const F = customField(proj(projectFromKey(key)), v.sort.f);
  const sortName =
    {
      manual: 'Manual',
      title: 'Title',
      due: 'Due date',
      priority: 'Priority',
      status: 'Status',
      created: 'Created',
      updated: 'Updated',
      assignee: 'Assignee',
      start: 'Start date',
      estimate: 'Estimate',
      project: 'Project',
      phase: 'Phase',
    }[F ? '' : v.sort.f] || (F ? esc(F.name) : 'Manual');
  return `<div class="toolbar" role="toolbar">
    <div class="inwrap">${ic('search', 13)}<input class="input search-sm" id="vq-${filterKey}" data-in="viewQ" data-key="${filterKey}" placeholder="Search tasks" value="${esc(q)}" aria-label="Search tasks"></div>
    <button class="btn btn-ghost ${filters.length ? 'on' : ''}" data-a="pop" data-pop="filter" data-key="${filterKey}">${ic('list-filter', 14)}Filter${filters.length ? ` <span class="badge accent" style="height:16px;padding:0 var(--space-075)">${filters.length}</span>` : ''}</button>
    <button class="btn btn-ghost" data-a="pop" data-pop="sort" data-key="${key}">${ic('arrow-up-down', 14)}<span class="hide-m">Sort:</span> ${sortName}</button>
    ${opt.group !== false ? `<button class="btn btn-ghost" data-a="pop" data-pop="group" data-key="${key}">${ic('rows-3', 14)}<span class="hide-m">Group:</span> ${{ status: 'Status', priority: 'Priority', assignee: 'Assignee', project: 'Project', due: 'Due date', phase: 'Phase', none: 'None' }[v.group]}</button>` : ''}
    ${opt.cols ? `<button class="btn btn-ghost" data-a="pop" data-pop="cols" data-key="${key}">${ic('columns-3', 14)}Columns</button>` : ''}
    ${opt.extra || ''}
    <span class="sp"></span>
    ${opt.right || ''}
  </div>${filterChips(filterKey)}`;
}
