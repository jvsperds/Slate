/* Project pages: notes, specs and decisions. */
import { ago, esc } from '../core/utils.js';
import { descHtml } from '../core/markdown.js';
import { ic } from '../core/icons.js';
import { D, S, hashFor, mem } from '../core/store.js';
import { empty, rteTools } from '../ui/helpers.js';

export const pagesOf = pid =>
  D()
    .pages.filter(g => g.project === pid)
    .sort((a, b) => a.title.localeCompare(b.title));

export function pagesHtml(p) {
  const list = pagesOf(p.id);
  const add = `<button class="btn btn-primary btn-sm" data-a="newPage" data-id="${p.id}">${ic('plus', 13)}New page</button>`;
  if (!list.length) return empty('book-open', 'No pages yet', 'Keep specs, decisions and meeting notes next to the work.', add);
  const g = list.find(x => x.id === S.ui.params.page) || list[0];
  return `<div class="pages">
    <nav class="pages-l" aria-label="Pages">${add}
      ${list.map(x => `<a class="sitem ${x === g ? 'on' : ''}" ${x === g ? 'aria-current="page"' : ''} href="${hashFor('project', { id: p.id, tab: 'pages', page: x.id })}" data-a="openPage" data-id="${x.id}">${ic('file-text', 14)}<span class="trunc">${esc(x.title)}</span></a>`).join('')}
    </nav>
    <article class="pages-b dsec" data-keep="page:${g.id}">
      <div class="row" style="align-items:flex-start;gap:var(--space-100)"><textarea class="ttl-edit grow" id="page-title" rows="1" maxlength="200" data-autosize data-blur="pageTitle" data-key-enter="blur" data-id="${g.id}" aria-label="Page title">${esc(g.title)}</textarea>
      <button class="ibtn ibtn-sm" data-a="delPage" data-id="${g.id}" data-tip="Delete page" aria-label="Delete page">${ic('trash-2', 15)}</button></div>
      <div class="row faint" style="font-size:var(--fs-xs);margin:var(--space-050) 0 var(--space-150);min-height:28px"><span>Created by ${esc(mem(g.by)?.name || 'someone')} · Updated ${ago(g.updated)}</span>${rteTools('page-body')}</div>
      <div class="rte"><div class="rte-body" id="page-body" style="min-height:50vh" contenteditable="true" data-rte="${g.id}" data-rte-page data-ph="Write something…" role="textbox" aria-multiline="true" aria-label="Page text">${descHtml(g.body)}</div></div>
    </article>
  </div>`;
}
