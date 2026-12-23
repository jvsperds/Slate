/* =====================================================================
   ACTIONS · PLANNING: automatic scheduling, baselines
   ===================================================================== */
import { TODAY, fmtDate, uid } from '../core/utils.js';
import { D, S, me, task, tasksOf } from '../core/store.js';
import { flush } from '../core/sync.js';
import { mutate, toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { openModal } from '../overlays/modals.js';
import { A, IN, restore, snapshot } from './actions.js';

/* The server moves the dates, so Undo also puts back the ones from before. */
function setAuto(ts, on, msg) {
  const was = ts.map(({ id, auto, start, due }) => ({ id, auto, start, due }));
  mutate(() => ts.forEach(t => (t.auto = on)));
  toast(msg, {
    action: 'Undo',
    onAction: () =>
      mutate(() =>
        was.forEach(({ id, ...old }) => {
          if (task(id)) Object.assign(task(id), old);
        }),
      ),
  });
}
A.toggleAuto = el => {
  const t = task(el.dataset.id);
  setAuto([t], !t.auto, t.auto ? `“${t.title}” is now scheduled by hand` : `“${t.title}” now follows its blockers`);
};
A.autoAll = el => {
  const ts = tasksOf(el.dataset.project).filter(t => t.deps.length && t.status !== 'done');
  if (!ts.length) return toast('No open task here has a blocker yet. Set “Blocked by” on a task first.', { kind: 'info' });
  const on = !ts.every(t => t.auto);
  const n = ts.filter(t => t.auto !== on);
  const tasks = `${n.length} task${n.length > 1 ? 's' : ''}`;
  setAuto(n, on, on ? `${tasks} now follow${n.length > 1 ? '' : 's'} their blockers` : `${tasks} now scheduled by hand`);
};

IN.baseline = el => {
  if (el.value !== 'new') {
    S.ui.baseline = el.value;
    return render();
  }
  render(); // the menu goes back to what is shown
  openModal({
    type: 'prompt',
    title: 'Save a baseline',
    label: 'Name',
    value: `Plan on ${fmtDate(TODAY, true)}`,
    run: async name => {
      if (!name || !(await flush())) return; // the server copies the tasks as it knows them
      const b = { id: uid('bl'), project: el.dataset.project, name: name.slice(0, 120), by: me().id, at: Date.now(), items: [] };
      mutate(() => D().baselines.unshift(b));
      if (!(await flush()) || !D().baselines.some(x => x.id === b.id)) return;
      S.ui.baseline = b.id;
      render();
      toast(`Saved ${b.name}. The timeline now shows what moves.`);
    },
  });
};
A.showBaseline = el => openModal({ type: 'baseline', id: el.dataset.id });
A.delBaseline = el => {
  const b = D().baselines.find(x => x.id === el.dataset.id);
  const snap = snapshot();
  S.ui.modals.pop();
  mutate(() => (D().baselines = D().baselines.filter(x => x !== b)));
  toast(`Deleted ${b.name}`, { action: 'Undo', onAction: () => restore(snap) });
};
