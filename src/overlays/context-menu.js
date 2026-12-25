/* ---------------- CONTEXT MENUS ---------------- */
import { ic } from '../core/icons.js';
import { colsOf } from '../core/constants.js';
import { esc } from '../core/utils.js';
import { D, S, me, mem, proj, projectFromKey, task, visibleProjects } from '../core/store.js';

export function ctxMenu(p) {
  const I = (act, icon, label, extra = '', r = '') =>
    `<button class="mi ${extra}" data-a="${act}" data-id="${p.id}" data-key="${p.key || ''}">${ic(icon, 15)}${label}${r ? `<span class="r">${r}</span>` : ''}</button>`;
  const sep = '<div class="msep"></div>';
  if (p.ctx === 'task') {
    const t = task(p.id);
    if (!t) return '';
    return (
      I('openTask', 'panel-right-open', 'Open') +
      I('editTask', 'pencil', 'Edit', '', 'E') +
      I('toggleDone', t.status === 'done' ? 'rotate-ccw' : 'circle-check', t.status === 'done' ? 'Reopen' : 'Mark complete') +
      sep +
      I('ctxStatus', 'circle-dot', 'Status…') +
      I('ctxAssign', 'user', 'Assign to…') +
      I('ctxPrio', 'signal-high', 'Priority…') +
      I('ctxMove', 'folder-input', 'Move to project…') +
      sep +
      I('toggleFavTask', 'star', t.fav ? 'Remove from favorites' : 'Add to favorites') +
      I('toggleFollow', t.follow ? 'bell-off' : 'bell', t.follow ? 'Stop following' : 'Follow') +
      I('copyLink', 'link', 'Copy link') +
      I('dupTask', 'copy', 'Duplicate') +
      I('archiveTask', 'archive', 'Archive') +
      sep +
      I('delTask', 'trash-2', 'Delete', 'danger', 'Del')
    );
  }
  if (p.ctx === 'dep') {
    const [from, to] = [task(p.vid), task(p.id)];
    if (!to?.deps.includes(from?.id)) return '';
    return `<div class="mh">Blocks</div><div class="row" style="gap:var(--space-100);padding:var(--space-075) var(--space-100);max-width:300px"><span class="trunc">${esc(from.title)}</span>${ic('arrow-right', 13)}<span class="trunc">${esc(to.title)}</span></div>${sep}<button class="mi" data-a="editLag" data-id="${to.id}" data-v="${from.id}">${ic('hourglass', 15)}Lag…${to.lags[from.id] ? `<span class="r">${to.lags[from.id]}d</span>` : ''}</button><button class="mi danger" data-a="unlinkDep" data-id="${to.id}" data-v="${from.id}">${ic('unlink', 15)}Remove link</button>`;
  }
  if (p.ctx === 'project') {
    const pr = proj(p.id);
    if (!pr) return '';
    return (
      I('openProject', 'arrow-up-right', 'Open') +
      I('toggleFavProj', 'star', pr.fav ? 'Remove from favorites' : 'Add to favorites') +
      I('editProject', 'pencil', 'Rename & edit') +
      I('editColumns', 'columns-3', 'Board columns…') +
      I('editFields', 'list-plus', 'Custom fields…') +
      I('share', 'share-2', 'Share') +
      I('copyLink', 'link', 'Copy link') +
      I('dupProject', 'copy', 'Duplicate…') +
      I('exportProject', 'download', 'Export tasks (CSV)') +
      sep +
      (visibleProjects().indexOf(pr) > 0 ? I('projUp', 'arrow-up', 'Move up in sidebar') : '') +
      (visibleProjects().indexOf(pr) < visibleProjects().length - 1 ? I('projDown', 'arrow-down', 'Move down in sidebar') : '') +
      sep +
      I('archiveProject', 'archive', pr.status === 'complete' ? 'Archive' : 'Archive project') +
      I('delProject', 'trash-2', 'Delete project', 'danger')
    );
  }
  if (p.ctx === 'column') {
    const pr = proj(projectFromKey(p.key));
    const c = colsOf(pr).find(x => x.id === p.id);
    if (!c) return '';
    return (
      `<div class="mh">${esc(c.name)}</div>` +
      I('colAdd', 'plus', 'Add task') +
      I(
        'colCollapse',
        'fold-horizontal',
        S.views[p.key]?.boardLane && S.views[p.key].boardLane !== 'none' ? 'Collapse column in all swimlanes' : 'Collapse column',
      ) +
      (c.status !== 'done' ? I('colDoneAll', 'check-check', 'Mark all as done') : I('colArchive', 'archive', 'Archive completed')) +
      I('colSortPrio', 'arrow-down-wide-narrow', 'Sort by priority') +
      (pr ? sep + `<button class="mi" data-a="editColumns" data-id="${pr.id}">${ic('columns-3', 15)}Edit columns…</button>` : '')
    );
  }
  if (p.ctx === 'member') {
    const m = mem(p.id);
    if (!m) return '';
    const canRm = ['Owner', 'Admin'].includes(me().role) && m.role !== 'Owner' && m.id !== D().me;
    return (
      I('viewProfile', 'user', 'View profile') +
      I('assignToMember', 'plus', 'Assign a task') +
      I('copyEmail', 'mail', 'Copy email') +
      (canRm
        ? I('ctxRole', 'shield', 'Change role…') +
          I('newLink', 'link', m.status === 'invited' ? 'New invite link…' : 'Password reset link…') +
          (m.totp ? I('resetTotp', 'shield', 'Turn off two-factor…') : '') +
          sep +
          I('removeMember', 'user-minus', 'Remove from workspace', 'danger')
        : '')
    );
  }
  if (p.ctx === 'file') {
    return (
      I('previewFile', 'eye', 'Preview') +
      I('renameFile', 'pencil', 'Rename') +
      I('moveFile', 'folder-input', 'Move to folder…') +
      I('copyLink', 'link', 'Copy link') +
      I('dupFile', 'copy', 'Duplicate') +
      sep +
      I('delFile', 'trash-2', 'Delete', 'danger')
    );
  }
  if (p.ctx === 'savedview') {
    return `<button class="mi" data-a="renameView" data-id="${p.vid}">${ic('pencil', 15)}Rename view</button><button class="mi danger" data-a="delView" data-id="${p.vid}">${ic('trash-2', 15)}Delete view</button>`;
  }
  return '';
}
