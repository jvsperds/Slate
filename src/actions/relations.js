/* =====================================================================
   ACTIONS · RELATIONS: relate tasks to each other
   ===================================================================== */
import { S, task } from '../core/store.js';
import { mutate, toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { A, IN, restore, snapshot, updateTask } from './actions.js';

IN.relKind = el => {
  S.ui.relKind = el.value;
  render();
};
A.addRel = el => {
  const kind = S.ui.relKind || 'relates';
  // “Includes” is “Part of”, stored on the other task.
  const [on, other, type] = kind === 'includes' ? [el.dataset.v, S.ui.pop.id, 'part'] : [S.ui.pop.id, el.dataset.v, kind];
  const { rels } = task(on);
  S.ui.pop = null;
  if (rels.some(r => r.type === type && r.task === other)) {
    render();
    return toast('These tasks already have that relation', { kind: 'info' });
  }
  updateTask(on, { rels: [...rels, { type, task: other }] });
};
A.delRel = el => {
  const t = task(el.dataset.id);
  const snap = snapshot();
  mutate(() => (t.rels = t.rels.filter(r => !(r.type === el.dataset.k && r.task === el.dataset.v))));
  toast('Relation removed', { action: 'Undo', onAction: () => restore(snap) });
};
