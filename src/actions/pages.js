/* =====================================================================
   ACTIONS · PAGES: create, open, rename, delete
   ===================================================================== */
import { $, uid } from '../core/utils.js';
import { D, S, save } from '../core/store.js';
import { mutate, toast } from '../ui/toast.js';
import { go } from '../shell/render.js';
import { A, BLUR, restore, snapshot } from './actions.js';

const page = id => D().pages.find(g => g.id === id);
const open = g => go('project', { id: g.project, tab: 'pages', page: g.id }, { tab: true });

A.openPage = el => open(page(el.dataset.id));
A.newPage = el => {
  const g = { id: uid('g'), project: el.dataset.id, title: 'Untitled', body: '', by: D().me, at: Date.now(), updated: Date.now() };
  mutate(() => D().pages.push(g));
  open(g);
  $('#page-title')?.select();
};
BLUR.pageTitle = el => {
  const g = page(el.dataset.id);
  const title = el.value.trim();
  if (!g || title === g.title) return;
  if (!title) return void (el.value = g.title);
  Object.assign(g, { title, updated: Date.now() });
  save();
  // Rendering here would swallow the click that moved the focus.
  $('.pages-l .on .trunc').textContent = title;
};
A.delPage = el => {
  const g = page(el.dataset.id);
  const snap = snapshot();
  mutate(() => {
    D().pages = D().pages.filter(x => x !== g);
  });
  if (S.ui.params.page === g.id) open({ project: g.project });
  toast(`Deleted ${g.title}`, { action: 'Undo', onAction: () => restore(snap) });
};
