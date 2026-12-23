/* =====================================================================
   ACTIONS · LINKS: make one task block another on the timeline
   ===================================================================== */
import { $, $$ } from '../core/utils.js';
import { S, task } from '../core/store.js';
import { flush } from '../core/sync.js';
import { mutate, toast } from '../ui/toast.js';
import { render } from '../shell/render.js';
import { aimLink, linkProblem, showLink } from '../views/timeline.js';
import { A } from './actions.js';

/* Undo also puts back dates that automatic scheduling moved. */
function setDeps(t, deps, msg) {
  const { id, deps: old, start, due, auto } = t;
  mutate(() => (t.deps = deps));
  toast(msg, {
    action: 'Undo',
    onAction: async () => {
      const now = task(id);
      if (!now) return;
      mutate(() => Object.assign(now, { deps: old }, auto && { start, due }));
      // The server takes a changed start as picked by hand, so automatic scheduling goes back on afterwards.
      if (auto && (await flush()) && task(id) && !task(id).auto) mutate(() => (task(id).auto = true));
    },
  });
}
export function endLink() {
  S.ui.linking = null;
  showLink();
}
function pick(id) {
  const from = task(S.ui.linking);
  const t = task(id);
  if (!from || !t || from === t) return endLink();
  const problem = linkProblem(from, t);
  if (problem) return toast(problem, { kind: 'info' });
  endLink();
  setDeps(t, [...t.deps, from.id], `“${from.title}” now blocks “${t.title}”${t.auto && t.status !== 'done' ? ', which moves to start after it' : ''}`);
}
/* While a link is being made, a click picks its second task or cancels. Returns true if the click is used up. */
export function clickLink(e) {
  const to = e.target.closest('.tl [data-id]');
  if (to) pick(to.dataset.id);
  else endLink();
  return !!e.target.closest('.tl');
}
/* The dot next to a bar, or a middle click on it, starts a link. Let go on another task to finish, or on the same one to pick by clicking. */
document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.('[data-bar]');
  const dot = e.button === 0 && e.target.closest?.('[data-link]');
  if (!b || (!dot && e.button !== 1)) return;
  if (S.ui.linking) return pick(b.dataset.bar);
  S.ui.linking = b.dataset.bar;
  showLink();
  const up = ev => {
    if (ev.pointerId !== e.pointerId) return;
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    if (dot) {
      S.ui.suppressClick = true;
      setTimeout(() => (S.ui.suppressClick = false), 60);
    }
    if (ev.type === 'pointercancel') return endLink();
    if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= 4) return;
    const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.tl [data-id]');
    if (to?.dataset.id === S.ui.linking) return;
    if (to) pick(to.dataset.id);
    if (S.ui.linking) endLink();
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
});
/* Keeps a middle click from scrolling the page, and a drag from the dot from selecting text. */
document.addEventListener('mousedown', e => {
  if (e.target.closest?.('[data-bar]') && (e.button === 1 || e.target.closest('[data-link]'))) e.preventDefault();
});
document.addEventListener('pointermove', e => S.ui.linking && aimLink(e.clientX, e.clientY));

/* A dependency line: hovering lights up its two tasks, clicking opens its menu. */
document.addEventListener('mouseover', e => {
  const g = e.target.closest?.('.tl-deps [data-from]');
  $$('.bar.lit').forEach(b => b.classList.remove('lit'));
  if (g) for (const id of [g.dataset.from, g.dataset.to]) $(`[data-bar="${CSS.escape(id)}"]`)?.classList.add('lit');
});
A.depMenu = (el, e) => {
  S.ui.pop = { type: 'ctx', ctx: 'dep', id: el.dataset.id, vid: el.dataset.vid, x: e.clientX, y: e.clientY, top: e.clientY };
  render();
};
A.unlinkDep = el => {
  const t = task(el.dataset.id);
  const from = task(el.dataset.v);
  S.ui.pop = null;
  setDeps(t, t.deps.filter(d => d !== from.id), `“${from.title}” no longer blocks “${t.title}”`); // prettier-ignore
};
