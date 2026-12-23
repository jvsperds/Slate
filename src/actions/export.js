/* =====================================================================
   ACTIONS · EXPORT: tasks as a CSV file
   ===================================================================== */
import { iso, plainText } from '../core/utils.js';
import { toCsv } from '../core/csv.js';
import { PR, ST } from '../core/constants.js';
import { D, S, allTasks, colOfTask, fieldVal, label, mem, minsOf, phaseOf, proj, task } from '../core/store.js';
import { fieldText } from '../ui/helpers.js';
import { toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { applyView, viewOf } from '../shell/view-engine.js';
import { A } from './actions.js';

const day = ts => (ts ? iso(new Date(ts)) : '');
const COLS = [
  ['Key', t => t.key],
  ['Title', t => t.title],
  ['Project', t => proj(t.project).name],
  ['Status', t => ST[t.status].name],
  ['Column', t => colOfTask(t).name],
  ['Priority', t => PR[t.priority].name],
  ['Assignee', t => mem(t.assignee)?.name],
  ['Start date', t => t.start],
  ['Due date', t => t.due],
  ['Labels', t => t.labels.map(i => label(i)?.name).join('; ')],
  ['Estimate', t => t.estimate],
  ['Hours logged', t => Math.round((minsOf(t.id) / 60) * 100) / 100],
  ['Subtasks', t => t.subtasks.map(s => `[${s.done ? 'x' : ' '}] ${s.title}`).join('\n')],
  ['Blocked by', t => t.deps.map(i => task(i)?.key).filter(Boolean).join('; ')], // prettier-ignore
  ['Phase', t => phaseOf(t)?.name],
  ['Created', t => day(t.created)],
  ['Completed', t => day(t.completedAt)],
  ['Archived', t => (t.archived ? 'Yes' : 'No')],
  ['Description', t => plainText(t.desc)],
];
export function downloadCsv(name, rows) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: `${name}-${day(Date.now())}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function download(name, tasks, fields = []) {
  const cols = [...COLS, ...fields.map(f => [f.name, t => fieldText(f, fieldVal(t, f))])];
  S.ui.pop = null;
  render();
  if (!tasks.length) return toast('There are no tasks to export', { kind: 'info' });
  downloadCsv(name, [cols.map(c => c[0]), ...tasks.map(t => cols.map(c => c[1](t)))]);
  toast(`Exported ${tasks.length} task${tasks.length === 1 ? '' : 's'}`);
}
/* A project's export has everything, archived tasks too. The Tasks page exports what its filters show. */
A.exportProject = el => {
  const p = proj(el.dataset.id);
  download(p.key, D().tasks.filter(t => t.project === p.id), p.fields); // prettier-ignore
};
A.exportTasks = () => download('tasks', applyView(allTasks(), viewOf('tasks')));
