/* Labels: the settings pane and the create / edit dialog. */
import { esc } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { LABEL_COLORS } from '../core/constants.js';
import { D, S, me } from '../core/store.js';
import { empty, lbl } from '../ui/helpers.js';

export function labelsPane() {
  const role = me().role;
  const admin = role === 'Owner' || role === 'Admin';
  const add = role === 'Guest' ? '' : `<button class="btn btn-primary" data-a="newLabel">${ic('plus', 14)}New label</button>`;
  const { labels, tasks } = D();
  if (!labels.length) return empty('tag', 'No labels yet', 'Create one here, or type its name in the label menu of any task.', add);
  const used = id => tasks.filter(t => t.labels.includes(id)).length;
  return `<div class="row" style="margin-bottom:var(--space-150)">${add}</div>
  <div class="panel" style="overflow:hidden">${labels
    .map(l => {
      const n = used(l.id);
      return `<div class="mini" style="cursor:default">${lbl(l.id)}<span class="grow"></span><span class="faint num" style="font-size:var(--fs-xs)">${n} task${n === 1 ? '' : 's'}</span>${admin ? `<button class="ibtn ibtn-sm" data-a="editLabel" data-id="${l.id}" aria-label="Edit ${esc(l.name)}">${ic('pencil', 14)}</button><button class="ibtn ibtn-sm" data-a="delLabel" data-id="${l.id}" aria-label="Delete ${esc(l.name)}">${ic('trash-2', 14)}</button>` : ''}</div>`;
    })
    .join('')}</div>
  ${admin ? '' : '<p class="hint" style="margin-top:var(--space-150)">Admins can rename, recolour and delete labels.</p>'}`;
}
export function labelModal(m, H) {
  const f = S.ui.lform;
  const err = S.ui.errors.lname;
  return `${H(m.edit ? 'Edit label' : 'New label')}
  <form class="modal-b" data-submit="submitLabel">
    <div class="field"><label class="label" for="lb-name">Name</label><input class="input ${err ? 'is-error' : ''}" id="lb-name" data-in="lform" maxlength="40" value="${esc(f.name)}" autofocus aria-invalid="${!!err}" aria-describedby="lb-name-err">${err ? `<span class="err" id="lb-name-err" role="alert">${ic('circle-alert', 12)}${esc(err)}</span>` : ''}</div>
    <div class="field"><span class="label" id="lb-color-l">Color</span><div class="swatches" role="radiogroup" aria-labelledby="lb-color-l">${LABEL_COLORS.map(c => `<button type="button" role="radio" aria-checked="${f.color === c}" class="sw ${f.color === c ? 'on' : ''}" style="--c:var(--${c});width:24px;height:var(--h-sm)" data-a="lformColor" data-v="${c}" aria-label="${c}">${f.color === c ? ic('check', 12) : ''}</button>`).join('')}</div></div>
  </form>
  <div class="modal-f"><span class="sp"></span><button class="btn btn-secondary" data-a="closeModal">Cancel</button><button class="btn btn-primary" data-a="submitLabel">${m.edit ? 'Save changes' : 'Create label'}</button></div>`;
}
