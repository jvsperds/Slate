/* =====================================================================
   ACTIONS · LABELS: create, edit, delete
   ===================================================================== */
import { $, uid } from '../core/utils.js';
import { LABEL_COLORS } from '../core/constants.js';
import { D, S, label } from '../core/store.js';
import { mutate, toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { openModal } from '../overlays/modals.js';
import { tgt } from '../overlays/popovers.js';
import { A, IN, confirmDlg, restore, snapshot, updateTask } from './actions.js';

const nextColor = () => LABEL_COLORS[D().labels.length % LABEL_COLORS.length];

A.newLabel = () => {
  S.ui.errors = {};
  S.ui.lform = { name: '', color: nextColor() };
  openModal({ type: 'label' });
};
A.editLabel = el => {
  const l = label(el.dataset.id);
  if (!l) return;
  S.ui.errors = {};
  S.ui.lform = { name: l.name, color: l.color };
  openModal({ type: 'label', edit: l.id });
};
IN.lform = el => {
  S.ui.lform.name = el.value;
  if (S.ui.errors.lname) {
    S.ui.errors.lname = null;
    render();
  }
};
A.lformColor = el => {
  S.ui.lform.color = el.dataset.v;
  render();
};
A.submitLabel = () => {
  const m = S.ui.modals.at(-1);
  const name = S.ui.lform.name.trim();
  const { color } = S.ui.lform;
  const taken = D().labels.some(l => l.id !== m.edit && l.name.toLowerCase() === name.toLowerCase());
  if (!name || taken) {
    S.ui.errors.lname = name ? `A label called “${name}” already exists` : 'Give the label a name';
    render();
    $('#lb-name')?.focus();
    return;
  }
  S.ui.modals.pop();
  mutate(() => {
    const l = m.edit && label(m.edit);
    if (l) Object.assign(l, { name, color });
    else D().labels.push({ id: uid('lb'), name, color });
  });
  toast(m.edit ? `Saved ${name}` : `Created ${name}`);
};
A.popCreateLabel = () => {
  const p = S.ui.pop;
  const l = { id: uid('lb'), name: p.q.trim().slice(0, 40), color: nextColor() };
  p.q = '';
  mutate(() => D().labels.push(l));
  updateTask(p.id, { labels: [...tgt(p).labels, l.id] });
  $('#pop-q')?.focus();
};
/* Tasks are left alone: the server hides a deleted label on them, so Undo brings it back everywhere. */
A.delLabel = el => {
  const l = label(el.dataset.id);
  const n = D().tasks.filter(t => t.labels.includes(l.id)).length;
  confirmDlg({
    title: `Delete ${l.name}?`,
    body: n ? `It will be removed from <b>${n} task${n === 1 ? '' : 's'}</b>. The tasks are not deleted.` : 'No task uses this label.',
    ok: 'Delete label',
    danger: true,
    icon: 'tag',
    run: () => {
      const snap = snapshot();
      mutate(() => {
        D().labels = D().labels.filter(x => x.id !== l.id);
      });
      toast(`Deleted ${l.name}`, { action: 'Undo', onAction: () => restore(snap) });
    },
  });
};
