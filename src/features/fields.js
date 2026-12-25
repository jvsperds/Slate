/* Custom fields: the dialog that edits a project's list of them. */
import { esc } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { FTYPES } from '../core/constants.js';
import { S, proj } from '../core/store.js';
import { rowButtons } from './columns.js';

export function fieldsModal(m, H) {
  const err = S.ui.errors.fields;
  return `${H('Custom fields', esc(proj(m.pid).name))}
  <form class="modal-b" data-submit="saveFields" data-keep="fields">
    <p class="hint" style="margin:0">Extra data for the tasks of this project. Set it in a task or in the table.</p>
    ${m.rows
      .map((f, i) => {
        const what = esc(f.name || 'new field');
        const T = FTYPES[f.type];
        return `<div><div class="row" style="gap:var(--space-075)">${ic(T.icon, 15)}<input class="input grow" id="row-${f.id}" data-in="rowName" data-i="${i}" maxlength="40" value="${esc(f.name)}" placeholder="Field name" aria-label="Field name" style="min-width:92px">${
          f.saved
            ? `<span class="faint" style="font-size:var(--fs-xs);width:132px;flex-shrink:0" title="The type of a field stays as it is">${T.name}</span>`
            : `<select class="select" data-in="fieldType" data-i="${i}" aria-label="Type of ${what}" style="width:132px;flex-shrink:0">${Object.entries(FTYPES)
                .map(([k, x]) => `<option value="${k}" ${k === f.type ? 'selected' : ''}>${x.name}</option>`)
                .join('')}</select>`
        }${rowButtons(i, m.rows.length, what)}</div>${
          T.options
            ? `<div style="display:grid;gap:var(--space-075);margin:var(--space-075) 0 var(--space-050) var(--space-250)">${f.options
                .map(
                  (o, j) =>
                    `<div class="row" style="gap:var(--space-075)"><input class="input grow" id="opt-${o.id}" data-in="optionName" data-key-enter="addOption" data-i="${i}" data-j="${j}" maxlength="60" value="${esc(o.name)}" placeholder="Option" aria-label="Option of ${what}"><button type="button" class="ibtn ibtn-sm" data-a="delOption" data-i="${i}" data-j="${j}" aria-label="Delete option ${esc(o.name)}">${ic('x', 14)}</button></div>`,
                )
                .join(
                  '',
                )}<div><button type="button" class="btn btn-ghost btn-sm" data-a="addOption" data-i="${i}">${ic('plus', 13)}Add option</button></div></div>`
            : ''
        }</div>`;
      })
      .join('')}
    ${err ? `<span class="err" role="alert">${ic('circle-alert', 12)}${esc(err)}</span>` : ''}
    <div><button type="button" class="btn btn-secondary btn-sm" data-a="newField">${ic('plus', 13)}Add field</button></div>
  </form>
  <div class="modal-f"><span class="sp"></span><button class="btn btn-secondary" data-a="closeModal">Cancel</button><button class="btn btn-primary" data-a="saveFields">Save fields</button></div>`;
}
