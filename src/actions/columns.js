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

/* The rows of the open list dialog: columns here, custom fields in fields.js. */
export const rows = () => S.ui.modals.at(-1).rows;

A.editColumns = el => {
  const p = proj(el.dataset.id);
  S.ui.errors = {};
  openModal({ type: 'columns', pid: p.id, rows: colsOf(p).map(c => ({ ...c, saved: true })) });
};
IN.rowName = el => {
  rows()[el.dataset.i].name = el.value;
};
IN.colStatus = el => {
  rows()[el.dataset.i].status = el.value;
  render();
};
A.rowMove = el => {
  const i = +el.dataset.i;
  const [c] = rows().splice(i, 1);
  rows().splice(i + +el.dataset.v, 0, c);
  render();
};
A.rowDel = el => {
  rows().splice(+el.dataset.i, 1);
  render();
};
A.colNew = () => {
  const c = { id: uid('cl'), name: '', status: 'progress' };
  const done = rows().findIndex(x => x.status === 'done');
  rows().splice(done < 0 ? rows().length : done, 0, c); // before Done, where new work goes
  render();
  $('#row-' + c.id)?.focus();
};
A.saveColumns = () => {
  const { pid } = S.ui.modals.at(-1);
  const list = rows().map(({ id, name, status }) => ({ id, name: name.trim(), status }));
  // An empty list would mean the five standard columns.
  S.ui.errors.columns = list.length ? columnsError(list) : 'Keep at least one column for open tasks and one for Done';
  if (S.ui.errors.columns) return render();
  S.ui.modals.pop();
  mutate(() => (proj(pid).columns = list));
  toast('Columns saved');
};
