/* ---------- BOARD ---------- */
import { esc, relDate } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { PR, colOf, colsOf } from '../core/constants.js';
import { S, colPatch, commentsOf, mem, pColor, proj, stepsOf } from '../core/store.js';
import { av, dueHtml, lbl, prIcon, progBar, stIcon } from '../ui/helpers.js';
import { fxc } from '../shell/render.js';

export function kcard(t, opt = {}) {
  const cc = commentsOf(t.id).length;
  const ac = t.attachments.length;
  const steps = stepsOf(t);
  const p = proj(t.project);
  return `<div class="kcard ${t.status === 'done' ? 'done' : ''}${fxc('done', t.id)}${fxc('added', t.id)}${fxc('moved', t.id)}" draggable="true" data-drag-card="${t.id}" data-a="openTask" data-id="${t.id}" data-ctx="task" data-mouse>
    ${t.labels.length ? `<div class="labels">${t.labels.map(lbl).join('')}</div>` : ''}
    <div class="top">${t.status === 'done' ? `<span class="done-ic" style="margin:var(--space-025) var(--space-100) 0 0;display:inline-flex" aria-label="Done">${stIcon('done', 14)}</span>` : ''}<span class="title" data-a="openTask" data-id="${t.id}">${esc(t.title)}</span></div>
    ${steps.total ? `<div class="subp">${ic('list-checks', 12)}<span class="num">${steps.done}/${steps.total}</span>${progBar(steps.pct, steps.done === steps.total ? 'green' : '')}</div>` : ''}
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
export function boardHtml(ts, key, opt = {}) {
  const p = proj(opt.project);
  return `<div class="board" data-keep="board:${key}">${colsOf(p)
    .map(s => {
      const name = esc(s.name);
      const gb = JSON.stringify({ ...colPatch(p, s), ...(p && { project: p.id }) });
      const col = ts.filter(t => colOf(p, t).id === s.id).sort((a, b) => a.order - b.order);
      const ck = key + ':' + s.id;
      if (S.ui.collapsedCols[ck])
        return `<div class="bcol collapsed" data-a="toggleCol" data-ck="${ck}" data-drop-col="${s.id}" data-key="${key}" role="button" aria-label="Expand ${name}" title="Expand">${stIcon(s.status)}<span class="vname">${name}<span class="faint">${col.length}</span></span></div>`;
      const comp = S.ui.composer && S.ui.composer.ctx === key && S.ui.composer.group === s.id;
      return `<section class="bcol" data-drop-col="${s.id}" data-key="${key}" aria-label="${name}">
      <div class="bcol-h">${stIcon(s.status)}<span>${name}</span><span class="cnt">${col.length}</span>
        <span class="acts"><button class="ibtn ibtn-xs" data-a="startComposer" data-ctx="${key}" data-group="${s.id}" data-gb='${gb}' data-tip="Add task" aria-label="Add task to ${name}">${ic('plus', 14)}</button><button class="ibtn ibtn-xs" data-a="ctxBtn" data-ctx="column" data-id="${s.id}" data-key="${key}" aria-label="Column options">${ic('ellipsis', 14)}</button></span></div>
      <div class="bcol-b" data-col-body="${s.id}">
        ${col.map(t => kcard(t, { showProj: !opt.project })).join('')}
        ${
          comp
            ? `<div class="composer"><textarea id="composer-in" data-key-enter="commitComposer" placeholder="Task name" rows="2" aria-label="New task name"></textarea><div class="row"><span class="faint" style="font-size:var(--fs-xs)">Enter to add · Esc to cancel</span><span class="sp"></span><button class="btn btn-sm btn-ghost" data-a="cancelComposer">Cancel</button><button class="btn btn-sm btn-primary" data-a="commitComposer">Add</button></div></div>`
            : `<button class="addcard" data-a="startComposer" data-ctx="${key}" data-group="${s.id}" data-gb='${gb}'>${ic('plus', 14)}Add task</button>`
        }
      </div>
    </section>`;
    })
    .join('')}</div>`;
}
