/* ---------- TABLE ---------- */
import { esc, fmtDate, iso } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { S, isOver, mem, phaseOf, pColor, proj, task } from '../core/store.js';
import { av, colPill, dueHtml, empty, fieldCtl, lbl, prPill, stIcon } from '../ui/helpers.js';
import { groupTasks, viewOf } from '../shell/view-engine.js';

export const TCOLS = [
  ['title', 'Task', 314],
  ['status', 'Status', 132],
  ['priority', 'Priority', 112],
  ['assignee', 'Assignee', 156],
  ['due', 'Due date', 112],
  ['start', 'Start date', 112],
  ['labels', 'Labels', 180],
  ['deps', 'Dependencies', 150],
  ['estimate', 'Estimate', 92],
  ['phase', 'Phase', 140],
  ['created', 'Created', 112],
  ['project', 'Project', 156],
];
/* A project's custom fields come after the standard columns; the fourth item is the field. */
export const tcols = p => [...TCOLS.filter(c => c[0] !== 'phase' || p?.phases.length), ...(p?.fields || []).map(f => ['cf:' + f.id, esc(f.name), 150, f])];
export function tcell(t, c) {
  const ed = S.ui.editCell && S.ui.editCell.id === t.id && S.ui.editCell.f === c;
  switch (c) {
    case 'title':
      return ed
        ? `<td class="sticky editing"><input id="edit-cell" data-blur="commitCell" data-key-enter="commitCell" data-id="${t.id}" data-f="title" value="${esc(t.title)}" aria-label="Title"></td>`
        : `<td class="sticky cell"><div class="cellbtn" data-a="openTask" data-id="${t.id}" data-dbl="editCell" data-f="title" title="Double-click to rename"><span class="row" style="gap:var(--space-100)">${stIcon(t.status, 13)}<span class="trunc" style="font-weight:450">${esc(t.title)}</span><span class="mono faint" style="font-size:var(--fs-xs);margin-left:auto">${t.key}</span></span></div></td>`;
    case 'status':
      return `<td class="cell"><div class="cellbtn" data-a="pop" data-pop="status" data-id="${t.id}"><span class="row" style="gap:var(--space-075)">${colPill(t)}</span></div></td>`;
    case 'priority':
      return `<td class="cell"><div class="cellbtn" data-a="pop" data-pop="priority" data-id="${t.id}"><span class="row" style="gap:var(--space-075)">${prPill(t.priority)}</span></div></td>`;
    case 'assignee':
      return `<td class="cell"><div class="cellbtn" data-a="pop" data-pop="assignee" data-id="${t.id}"><span class="row" style="gap:var(--space-075)">${av(t.assignee, 'sm', false)}<span class="trunc ${t.assignee ? '' : 'faint'}">${esc(mem(t.assignee)?.name || 'Unassigned')}</span></span></div></td>`;
    case 'due':
      return `<td class="cell"><div class="cellbtn num" data-a="pop" data-pop="date" data-field="due" data-id="${t.id}" style="${isOver(t) ? 'color:var(--red)' : ''}">${t.due ? fmtDate(t.due) : '<span class="faint">—</span>'}</div></td>`;
    case 'start':
      return `<td class="cell"><div class="cellbtn num" data-a="pop" data-pop="date" data-field="start" data-id="${t.id}">${t.start ? fmtDate(t.start) : '<span class="faint">—</span>'}</div></td>`;
    case 'labels':
      return `<td class="cell"><div class="cellbtn" data-a="pop" data-pop="labels" data-id="${t.id}"><span class="row" style="gap:var(--space-050)">${t.labels.map(lbl).join('') || '<span class="faint">—</span>'}</span></div></td>`;
    case 'deps':
      return `<td class="cell"><div class="cellbtn" data-a="pop" data-pop="deps" data-id="${t.id}">${t.deps.map(d => (task(d) ? `<span class="depchip" title="${esc(task(d).title)}">${task(d).key}</span>` : '')).join('') || '<span class="faint">—</span>'}</div></td>`;
    case 'estimate':
      return ed
        ? `<td class="editing"><input id="edit-cell" data-blur="commitCell" data-key-enter="commitCell" data-id="${t.id}" data-f="estimate" value="${esc(t.estimate || '')}" placeholder="e.g. 2d" aria-label="Estimate"></td>`
        : `<td class="cell"><div class="cellbtn num" data-dbl="editCell" data-id="${t.id}" data-f="estimate" data-a="editCell" title="Click to edit">${t.estimate ? esc(t.estimate) : '<span class="faint">—</span>'}</div></td>`;
    case 'phase':
      return `<td class="cell"><div class="cellbtn" data-a="pop" data-pop="phase" data-id="${t.id}"><span class="trunc">${esc(phaseOf(t)?.name || '') || '<span class="faint">—</span>'}</span></div></td>`;
    case 'created':
      return `<td class="num muted">${fmtDate(iso(new Date(t.created)))}</td>`;
    case 'project':
      return `<td class="cell"><div class="cellbtn" data-a="pop" data-pop="project" data-id="${t.id}"><span class="row" style="gap:var(--space-075)"><span class="pdot" style="--c:${pColor(proj(t.project))}"></span><span class="trunc">${esc(proj(t.project).name)}</span></span></div></td>`;
  }
}
export function tableHtml(ts, key, p, filterKey = key) {
  const v = viewOf(key);
  if (p && !v._projHidden) {
    v._projHidden = true;
    if (!v.hidden.includes('project')) v.hidden.push('project');
  }
  const cols = tcols(p).filter(c => c[0] === 'title' || !v.hidden.includes(c[0]));
  const w = c => v.colW[c[0]] || c[2];
  const groups = groupTasks(ts, v.group, p);
  const totalW = cols.reduce((a, c) => a + w(c), 0);
  if (!ts.length)
    return empty(
      'search-x',
      'No results found',
      'No tasks match these filters.',
      `<button class="btn btn-secondary btn-sm" data-a="clearFilters" data-key="${filterKey}">Clear filters</button>`,
    );
  return `<div class="tbl-wrap hide-m" data-keep="tbl:${key}"><table class="tbl" style="width:${totalW}px" aria-label="Tasks table">
    <colgroup>${cols.map(c => `<col data-col="${c[0]}" style="width:${w(c)}px">`).join('')}</colgroup>
    <thead><tr>${cols.map(c => `<th class="${c[0] === 'title' ? 'sticky' : ''}" style="position:sticky" scope="col" ${v.sort.f === c[0] ? `aria-sort="${v.sort.dir > 0 ? 'ascending' : 'descending'}"` : ''}><div class="thi" data-a="sortBy" data-key="${key}" data-f="${['labels', 'deps'].includes(c[0]) ? 'manual' : c[0]}">${c[1]}${v.sort.f === c[0] ? ic(v.sort.dir > 0 ? 'arrow-up' : 'arrow-down', 11) : ''}</div><span class="rsz" data-rsz="${c[0]}" data-key="${key}" aria-hidden="true"></span></th>`).join('')}</tr></thead>
    <tbody>${groups
      .map(
        g => `${v.group !== 'none' ? `<tr class="grow-row"><td class="sticky" colspan="${cols.length}"><span class="row" style="gap:var(--space-075)">${g.html || ''}${esc(g.name)}<span class="faint" style="font-weight:500">${g.tasks.length}${g.note ? ` · ${g.note}` : ''}</span></span></td></tr>` : ''}
      ${g.tasks.map(t => `<tr data-ctx="task" data-id="${t.id}">${cols.map(c => (c[3] ? `<td><span class="row" style="gap:var(--space-025)">${fieldCtl(t, c[3], 'pillbtn')}</span></td>` : tcell(t, c[0]))).join('')}</tr>`).join('')}`,
      )
      .join('')}
      <tr><td class="sticky cell" colspan="${cols.length}"><div class="cellbtn" data-a="newTask" ${p ? `data-project="${p.id}"` : ''} style="color:var(--text-3)"><span class="row" style="gap:var(--space-075)">${ic('plus', 14)}New task</span></div></td></tr>
    </tbody></table></div>
    <div class="only-m" style="padding:var(--space-100) var(--space-200) 90px">${ts.map(t => `<div class="panel" style="padding:var(--space-150);margin-bottom:var(--space-100)" data-a="openTask" data-id="${t.id}"><div class="row" style="margin-bottom:var(--space-100)">${stIcon(t.status)}<b style="font-weight:500" class="grow">${esc(t.title)}</b><span class="mono faint" style="font-size:var(--fs-xs)">${t.key}</span></div><div class="row" style="flex-wrap:wrap;gap:var(--space-150);font-size:var(--fs-xs)" class="muted">${prPill(t.priority)}${av(t.assignee, 'sm', false)}<span class="muted">${esc(mem(t.assignee)?.name || 'Unassigned')}</span>${dueHtml(t)}${t.estimate ? `<span class="faint">${ic('timer', 12)} ${esc(t.estimate)}</span>` : ''}</div></div>`).join('')}</div>`;
}
