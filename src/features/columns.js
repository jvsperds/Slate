/* Board columns: the dialog that edits a project's list of them. */
import { esc } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { STATUSES, colOf } from '../core/constants.js';
import { S, proj, tasksOf } from '../core/store.js';
import { stIcon } from '../ui/helpers.js';

/* Move up, move down and remove, for one row of an editable list. */
export const rowButtons = (i, n, what) =>
  `<button type="button" class="ibtn ibtn-sm" data-a="rowMove" data-i="${i}" data-v="-1" aria-label="Move ${what} up" ${i ? '' : 'disabled'}>${ic('arrow-up', 14)}</button><button type="button" class="ibtn ibtn-sm" data-a="rowMove" data-i="${i}" data-v="1" aria-label="Move ${what} down" ${i < n - 1 ? '' : 'disabled'}>${ic('arrow-down', 14)}</button><button type="button" class="ibtn ibtn-sm" data-a="rowDel" data-i="${i}" aria-label="Delete ${what}">${ic('trash-2', 14)}</button>`;

export function columnsModal(m, H) {
  const p = proj(m.pid);
  const cols = m.rows;
  const err = S.ui.errors.columns;
  const count = c => tasksOf(p.id).filter(t => colOf(p, t).id === c.id).length;
  return `${H('Board columns', esc(p.name))}
  <form class="modal-b" data-submit="saveColumns">
    <p class="hint" style="margin:0">Each column belongs to a status. Filters and reports across projects use the status.</p>
    ${cols
      .map((c, i) => {
        const what = esc(c.name || 'new column');
        const n = c.saved ? count(c) : 0;
        return `<div class="row" style="gap:var(--space-075)">${stIcon(c.status)}<input class="input grow" id="row-${c.id}" data-in="rowName" data-i="${i}" maxlength="40" value="${esc(c.name)}" placeholder="Column name" aria-label="Column name" style="min-width:92px">${
          c.saved
            ? `<span class="faint" style="font-size:var(--fs-xs);width:132px;flex-shrink:0" title="The status of a column stays as it is">${STATUSES.find(s => s.id === c.status).name}${n ? ` · ${n} task${n === 1 ? '' : 's'}` : ''}</span>`
            : `<select class="select" data-in="colStatus" data-i="${i}" aria-label="Status of ${what}" style="width:132px;flex-shrink:0">${STATUSES.map(s => `<option value="${s.id}" ${s.id === c.status ? 'selected' : ''}>${s.name}</option>`).join('')}</select>`
        }${rowButtons(i, cols.length, what)}</div>`;
      })
      .join('')}
    ${err ? `<span class="err" role="alert">${ic('circle-alert', 12)}${esc(err)}</span>` : ''}
    <div><button type="button" class="btn btn-secondary btn-sm" data-a="colNew">${ic('plus', 13)}Add column</button></div>
    <p class="hint" style="margin:0">Tasks in a column you delete move to another one with the same status, or to the nearest open one.</p>
  </form>
  <div class="modal-f"><span class="sp"></span><button class="btn btn-secondary" data-a="closeModal">Cancel</button><button class="btn btn-primary" data-a="saveColumns">Save columns</button></div>`;
}
