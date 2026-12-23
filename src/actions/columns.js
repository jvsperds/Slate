/* =====================================================================
   ACTIONS · COLUMNS: edit a project's board columns
   ===================================================================== */
import { $, uid } from '../core/utils.js';
import { colsOf, columnsError } from '../core/constants.js';
import { S, proj } from '../core/store.js';
import { mutate, toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { openModal } from '../overlays/modals.js';
import { A, IN } from './actions.js';

const cols = () => S.ui.modals.at(-1).cols;

A.editColumns = el => {
  const p = proj(el.dataset.id);
  S.ui.errors = {};
  openModal({ type: 'columns', pid: p.id, cols: colsOf(p).map(c => ({ ...c, saved: true })) });
};
IN.colName = el => {
  cols()[el.dataset.i].name = el.value;
};
IN.colStatus = el => {
  cols()[el.dataset.i].status = el.value;
  render();
};
A.colMove = el => {
  const i = +el.dataset.i;
  const [c] = cols().splice(i, 1);
  cols().splice(i + +el.dataset.v, 0, c);
  render();
};
A.colDel = el => {
  cols().splice(+el.dataset.i, 1);
  render();
};
A.colNew = () => {
  const c = { id: uid('cl'), name: '', status: 'progress' };
  const done = cols().findIndex(x => x.status === 'done');
  cols().splice(done < 0 ? cols().length : done, 0, c); // before Done, where new work goes
  render();
  $('#col-' + c.id)?.focus();
};
A.saveColumns = () => {
  const { pid } = S.ui.modals.at(-1);
  const list = cols().map(({ id, name, status }) => ({ id, name: name.trim(), status }));
  // An empty list would mean the five standard columns.
  S.ui.errors.columns = list.length ? columnsError(list) : 'Keep at least one column for open tasks and one for Done';
  if (S.ui.errors.columns) return render();
  S.ui.modals.pop();
  mutate(() => (proj(pid).columns = list));
  toast('Columns saved');
};
