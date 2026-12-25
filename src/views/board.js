/* ---------- BOARD ---------- */
import { esc, relDate } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { PR, colOf, colsOf } from '../core/constants.js';
import { S, colPatch, commentsOf, mem, openBlockers, pColor, proj, stepsOf } from '../core/store.js';
import { av, dueHtml, fieldCtl, lbl, prIcon, progBar, stIcon } from '../ui/helpers.js';
import { fxc } from '../shell/render.js';
import { groupTasks, viewOf } from '../shell/view-engine.js';

export function kcard(t, opt = {}) {
  const cc = commentsOf(t.id).length;
  const ac = t.attachments.length;
  const steps = stepsOf(t);
  const p = proj(t.project);
  const blockers = openBlockers(t);
  const fields = opt.fields || [];
  return `<div class="kcard ${t.status === 'done' ? 'done' : ''}${fxc('done', t.id)}${fxc('added', t.id)}${fxc('moved', t.id)}" draggable="true" data-drag-card="${t.id}" data-a="openTask" data-id="${t.id}" data-ctx="task" data-mouse>
    ${t.labels.length ? `<div class="labels">${t.labels.map(lbl).join('')}</div>` : ''}
    <div class="top">${opt.selectable ? `<input type="checkbox" class="check board-select" data-a="selRow" data-id="${t.id}" ${S.ui.sel.has(t.id) ? 'checked' : ''} aria-label="Select ${esc(t.title)}">` : ''}${t.status === 'done' ? `<span class="done-ic" style="margin:var(--space-025) var(--space-100) 0 0;display:inline-flex" aria-label="Done">${stIcon('done', 14)}</span>` : ''}<span class="title" data-a="openTask" data-id="${t.id}">${esc(t.title)}</span></div>
    ${steps.total ? `<div class="subp">${ic('list-checks', 12)}<span class="num">${steps.done}/${steps.total}</span>${progBar(steps.pct, steps.done === steps.total ? 'green' : '')}</div>` : ''}
    ${blockers.length ? `<button class="badge board-blocked" data-a="pop" data-pop="board-blockers" data-id="${t.id}" aria-haspopup="true">${ic('circle-alert', 13)}Blocked by ${esc(blockers[0].key)}${blockers.length > 1 ? ` +${blockers.length - 1}` : ''}</button>` : ''}
    ${fields.length ? `<dl class="board-fields">${fields.map(f => `<div><dt class="trunc" title="${esc(f.name)}">${esc(f.name)}</dt><dd>${fieldCtl(t, f, 'pillbtn')}</dd></div>`).join('')}</dl>` : ''}
    <div class="meta">
      ${opt.showProj ? `<span class="m" data-tip="${esc(p.name)}"><span class="pdot" style="--c:${pColor(p)}"></span></span>` : ''}
      <span class="key">${t.key}</span>
      <button class="m" data-a="pop" data-pop="priority" data-id="${t.id}" data-tip="${PR[t.priority].name}" aria-label="Priority: ${PR[t.priority].name}">${prIcon(t.priority, 13)}</button>
      ${t.due ? `<button class="m" data-a="pop" data-pop="date" data-field="due" data-id="${t.id}" aria-label="Due date: ${relDate(t.due)}">${dueHtml(t)}</button>` : ''}
      ${t.recur ? `<span class="m" data-tip="Repeats ${t.recur.toLowerCase()}">${ic('repeat', 12)}</span>` : ''}
      ${cc ? `<span class="m" aria-label="${cc} comments">${ic('message-square', 12)}${cc}</span>` : ''}
      ${ac ? `<span class="m" aria-label="${ac} attachments">${ic('paperclip', 12)}${ac}</span>` : ''}
      <button class="m" data-a="pop" data-pop="assignee" data-id="${t.id}" style="margin-left:auto" aria-label="Assignee: ${esc(mem(t.assignee)?.name || 'Unassigned')}">${av(t.assignee, 'sm')}</button>
    </div>
    <div class="hacts"><button class="ibtn ibtn-xs" data-a="toggleDone" data-id="${t.id}" data-tip="${t.status === 'done' ? 'Reopen' : 'Mark complete'}" aria-label="${t.status === 'done' ? 'Reopen' : 'Mark complete'}">${ic(t.status === 'done' ? 'rotate-ccw' : 'check', 13)}</button><button class="ibtn ibtn-xs" data-a="editTask" data-id="${t.id}" data-tip="Quick edit" aria-label="Quick edit">${ic('pencil', 12)}</button><button class="ibtn ibtn-xs" data-a="ctxBtn" data-ctx="task" data-id="${t.id}" aria-label="More">${ic('ellipsis', 13)}</button></div>
  </div>`;
}
export function boardControls(ts, key, p) {
  const lane = viewOf(key).boardLane || 'none';
  const n = ts.filter(t => S.ui.sel.has(t.id) && !S.ui.collapsedCols[key + ':' + colOf(p, t).id]).length;
  return `<span class="board-lane-picker"><select class="select" data-in="boardLane" data-key="${key}" aria-label="Swimlanes">
    ${[
      ['none', 'No swimlanes'],
      ['assignee', 'By assignee'],
      ['phase', 'By phase'],
    ]
      .map(([id, name]) => `<option value="${id}" ${lane === id ? 'selected' : ''}>${name}</option>`)
      .join('')}
  </select></span><button class="btn btn-ghost" data-a="pop" data-pop="board-fields" data-key="${key}">${ic('list-plus', 14)}Card fields</button>${
    n
      ? `<div class="row board-bulk"><span aria-live="polite">${n} selected</span>
    <button class="btn btn-secondary" data-a="pop" data-pop="board-move" data-key="${key}">Move to column</button>
    <button class="ibtn" data-a="clearSel" aria-label="Clear selection">${ic('x', 14)}</button></div>`
      : ''
  }`;
}

export function boardHtml(ts, key, opt = {}) {
  const p = proj(opt.project);
  const visibleFields = p ? viewOf(key).boardFields || [] : [];
  const fields = p?.fields.filter(f => visibleFields.includes(f.id));
  const mode = p && viewOf(key).boardLane;
  const lanes = mode === 'assignee' || mode === 'phase' ? groupTasks(ts, mode, p) : [];
  const cols = (tasks, lane) =>
    colsOf(p)
      .map(s => {
        const name = esc(s.name);
        const gb = esc(JSON.stringify({ ...colPatch(p, s), ...(p && { project: p.id }), ...lane?.set }));
        const col = tasks.filter(t => colOf(p, t).id === s.id);
        const ck = key + ':' + s.id;
        const group = lane ? JSON.stringify([mode, lane.key, s.id]) : s.id;
        const laneAttrs = lane ? `data-lane-field="${mode}" data-lane-value="${esc(lane.set[mode] || '')}"` : '';
        if (S.ui.collapsedCols[ck])
          return `<button class="bcol collapsed" data-a="toggleCol" data-ck="${ck}" data-gk="${esc(group)}" data-drop-col="${s.id}" data-key="${key}" ${laneAttrs} aria-label="Expand ${name}" title="Expand">${stIcon(s.status)}<span class="vname">${name}<span class="faint">${col.length}</span></span></button>`;
        const comp = S.ui.composer && S.ui.composer.ctx === key && S.ui.composer.group === group;
        return `<section class="bcol" data-drop-col="${s.id}" data-key="${key}" ${laneAttrs} aria-label="${name}">
      <div class="bcol-h">${stIcon(s.status)}<span>${name}</span><span class="cnt">${col.length}</span>
        <span class="acts"><button class="ibtn ibtn-xs" data-a="startComposer" data-ctx="${key}" data-gk="${esc(group)}" data-group="${esc(group)}" data-gb='${gb}' data-tip="Add task" aria-label="Add task to ${name}">${ic('plus', 14)}</button><button class="ibtn ibtn-xs" data-a="ctxBtn" data-ctx="column" data-id="${s.id}" data-key="${key}" data-gk="${esc(group)}" aria-label="Column options">${ic('ellipsis', 14)}</button></span></div>
      <div class="bcol-b" data-col-body="${s.id}">
        ${col.map(t => kcard(t, { showProj: !p, selectable: !!p, fields })).join('')}
        ${
          comp
            ? `<div class="composer"><textarea id="composer-in" data-key-enter="commitComposer" data-bulk-lines placeholder="Paste or type one task per line" rows="2" aria-label="New task names" aria-describedby="board-composer-help"></textarea><span class="faint" id="board-composer-help">Shift+Enter adds a new line</span><div class="row"><span class="sp"></span><button class="btn btn-sm btn-ghost" data-a="cancelComposer">Cancel</button><button class="btn btn-sm btn-primary" data-a="commitComposer">Add</button></div></div>`
            : `<button class="addcard" data-a="startComposer" data-ctx="${key}" data-gk="${esc(group)}" data-group="${esc(group)}" data-gb='${gb}'>${ic('plus', 14)}Add task</button>`
        }
      </div>
    </section>`;
      })
      .join('');
  const body = lanes.length
    ? lanes
        .map(
          lane =>
            `<section class="board-lane" aria-label="${esc(lane.name)}"><h2 class="board-lane-title">${lane.html}${esc(lane.name)}</h2><div class="board-lane-columns">${cols(lane.tasks, lane)}</div></section>`,
        )
        .join('')
    : cols(ts);
  return `<div class="board${lanes.length ? ' board-grouped' : ''}" data-keep="board:${key}">${body}</div>`;
}
