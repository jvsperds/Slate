/* =====================================================================
   ACTIONS · TIME: the time report's filters and export
   ===================================================================== */
import { mem, proj } from '../core/store.js';
import { toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { timeFilter, timeRows } from '../pages/time.js';
import { A, IN } from './actions.js';
import { downloadCsv } from './export.js';

IN.timeF = el => {
  timeFilter()[el.dataset.f] = el.value;
  render();
};
A.exportTime = () => {
  const rows = timeRows();
  if (!rows.length) return toast('There is no time to export', { kind: 'info' });
  downloadCsv('time', [
    ['Date', 'Person', 'Project', 'Key', 'Task', 'Hours', 'Note'],
    ...rows.map(e => [e.date, mem(e.by)?.name, proj(e.t.project).name, e.t.key, e.t.title, Math.round((e.mins / 60) * 100) / 100, e.note]),
  ]);
  toast(`Exported ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`);
};
