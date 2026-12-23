/* =====================================================================
   ACTIONS · CUSTOM FIELDS: a project's list of them, and the values on tasks
   ===================================================================== */
import { $, uid } from '../core/utils.js';
import { FTYPES, fieldValue, fieldsError } from '../core/constants.js';
import { clone } from '../core/diff.js';
import { S, fieldVal, proj, task } from '../core/store.js';
import { mutate, toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { openModal } from '../overlays/modals.js';
import { A, IN, KEY, restore, setField, snapshot } from './actions.js';
import { rows } from './columns.js';

const newOption = () => ({ id: uid('op'), name: '' });

A.editFields = el => {
  const p = proj(el.dataset.id);
  S.ui.errors = {};
  openModal({ type: 'fields', pid: p.id, rows: clone(p.fields).map(f => ({ ...f, saved: true })) });
};
IN.fieldType = el => {
  const f = rows()[el.dataset.i];
  f.type = el.value;
  if (FTYPES[f.type].options) f.options ??= [newOption()];
  render();
};
IN.optionName = el => {
  rows()[el.dataset.i].options[el.dataset.j].name = el.value;
};
A.addOption = el => {
  const o = newOption();
  rows()[el.dataset.i].options.push(o);
  render();
  $('#opt-' + o.id)?.focus();
};
KEY.addOption = A.addOption;
A.delOption = el => {
  rows()[el.dataset.i].options.splice(+el.dataset.j, 1);
  render();
};
A.newField = () => {
  const f = { id: uid('fl'), name: '', type: 'text' };
  rows().push(f);
  render();
  $('#row-' + f.id)?.focus();
};
A.saveFields = () => {
  const p = proj(S.ui.modals.at(-1).pid);
  const list = rows().map(({ id, name, type, options }) => ({
    id,
    name: name.trim(),
    type,
    ...(FTYPES[type].options && { options: options.map(o => ({ id: o.id, name: o.name.trim() })).filter(o => o.name) }),
  }));
  S.ui.errors.fields = fieldsError(list);
  if (S.ui.errors.fields) return render();
  const snap = snapshot();
  S.ui.modals.pop();
  mutate(() => (p.fields = list));
  toast('Fields saved', { action: 'Undo', onAction: () => restore(snap) });
};

/* values */
A.toggleField = el => {
  const { id, field } = el.dataset;
  setField(id, field, task(id).custom[field] ? null : true);
};
A.openLink = () => {}; // the browser follows the link; this keeps the click from what is around it
A.popToggleOption = el => {
  const { id, field } = S.ui.pop;
  const f = proj(task(id).project).fields.find(x => x.id === field);
  const on = fieldVal(task(id), f) || [];
  const v = el.dataset.v;
  setField(id, field, fieldValue(f, on.includes(v) ? on.filter(x => x !== v) : [...on, v]));
};
A.saveField = () => {
  const p = S.ui.pop;
  const el = $('#pop-field');
  const f = proj(task(p.id).project).fields.find(x => x.id === p.field);
  let v = el.value.trim();
  if (f.type === 'number' && v) v = +v;
  if (f.type === 'link' && v && !/^[a-z][a-z\d+.-]*:/i.test(v)) v = 'https://' + v;
  v = el.validity.badInput ? undefined : fieldValue(f, v);
  if (v === undefined) {
    Object.assign(p, { val: el.value, err: f.type === 'link' ? 'Enter a web address' : 'Enter a number' });
    return render();
  }
  S.ui.pop = null;
  setField(p.id, p.field, v);
};
