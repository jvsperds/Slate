/* =====================================================================
   PROJECT PAGE + VIEWS: overview, board, list, table, calendar, timeline, files, activity
   ===================================================================== */
import { esc } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { PSTAT } from '../core/constants.js';
import { D, S, canSee, hashFor, proj, tasksOf } from '../core/store.js';
import { avStack, empty, pIcon } from '../ui/helpers.js';
import { applyView, groupTasks, projectFilterKey, viewOf, viewToolbar } from '../shell/view-engine.js';
import { listHtml } from '../components/task-list.js';
import { page404, stateDenied } from './errors.js';
import { projActivity, projOverview } from '../views/project-overview.js';
import { boardControls, boardHtml } from '../views/board.js';
import { tableHtml } from '../views/table.js';
import { calendarHtml } from '../views/calendar.js';
import { timelineHtml, tlControls } from '../views/timeline.js';
import { pagesHtml } from '../features/pages.js';
import { filesHtml } from '../views/files.js';

export const PTABS = [
  ['overview', 'Overview', 'layout-dashboard'],
  ['board', 'Board', 'square-kanban'],
  ['list', 'List', 'list'],
  ['table', 'Table', 'table-2'],
  ['calendar', 'Calendar', 'calendar'],
  ['timeline', 'Timeline', 'chart-gantt'],
  ['pages', 'Pages', 'book-open'],
  ['files', 'Files', 'paperclip'],
  ['activity', 'Activity', 'activity'],
];

export function pageProject() {
  const p = proj(S.ui.params.id);
  if (!p) return page404();
  if (!canSee(p)) return stateDenied(p);
  const tab = S.ui.params.tab || 'board';
  const views = D().savedViews.filter(v => v.project === p.id);
  let body = '';
  const key = 'p:' + p.id;
  const ts = tasksOf(p.id);
  if (tab.startsWith('v:')) {
    const sv = views.find(v => 'v:' + v.id === tab);
    if (!sv) body = page404();
    else {
      const k = 'sv:' + sv.id;
      if (!S.views[k]) {
        viewOf(k);
        S.views[k].filters = JSON.parse(JSON.stringify(sv.filters));
      }
      body = taskViewBody(sv.type, applyView(ts, viewOf(k), p), k, p);
    }
  } else if (tab === 'overview') body = projOverview(p);
  else if (tab === 'pages') body = pagesHtml(p);
  else if (tab === 'files') body = filesHtml(p.id);
  else if (tab === 'activity') body = projActivity(p);
  else {
    const filterKey = projectFilterKey(p.id, tab);
    body = filterKey ? taskViewBody(tab, applyView(ts, viewOf(key), p, viewOf(filterKey)), key, p, filterKey) : page404();
  }

  return `<div class="page flush">
    <div class="proj-h">
      <div class="t">
        ${pIcon(p, 'lg', 18)}
        <h1>${esc(p.name)}</h1>
        <button class="ibtn ibtn-sm" data-a="toggleFavProj" data-id="${p.id}" data-tip="${p.fav ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${p.fav}" aria-label="Favorite" style="${p.fav ? 'color:var(--amber)' : ''}">${ic('star', 15)}</button>
        <button class="pillbtn bordered" data-a="pop" data-pop="pstatus" data-id="${p.id}" aria-label="Project status: ${PSTAT[p.status].name}" style="height:var(--h-sm)"><span class="pdot" style="--c:${PSTAT[p.status].c};border-radius:50%;width:8px;height:8px"></span>${PSTAT[p.status].name}${ic('chevron-down', 12)}</button>
        <span class="sp"></span>
        <div class="row" style="gap:var(--space-050)">
          <button class="row" data-a="share" data-id="${p.id}" aria-label="Members (${p.members.length})" style="gap:0">${avStack(p.members, 5, 'md')}</button>
          <button class="ibtn ibtn-sm" data-a="share" data-id="${p.id}" data-tip="Add member" aria-label="Add member">${ic('user-plus', 15)}</button>
          <button class="btn btn-secondary btn-sm hide-m" data-a="share" data-id="${p.id}">${ic('share-2', 13)}Share</button>
          <button class="ibtn ibtn-sm" data-a="editProject" data-id="${p.id}" data-tip="Project settings" aria-label="Project settings">${ic('settings', 15)}</button>
          <button class="ibtn ibtn-sm" data-a="ctxBtn" data-ctx="project" data-id="${p.id}" aria-label="More">${ic('ellipsis', 15)}</button>
        </div>
      </div>
      <nav class="tabs" aria-label="Project views">
        ${PTABS.map(([k, n, i]) => `<a href="${hashFor('project', { id: p.id, tab: k })}" ${tab === k ? 'aria-current="page"' : ''} class="tab ${tab === k ? 'on' : ''}" data-a="go" data-r="project" data-id="${p.id}" data-tab="${k}">${ic(i, 14)}${n}</a>`).join('')}
        ${views.map(v => `<a href="${hashFor('project', { id: p.id, tab: 'v:' + v.id })}" ${tab === 'v:' + v.id ? 'aria-current="page"' : ''} class="tab ${tab === 'v:' + v.id ? 'on' : ''}" data-a="go" data-r="project" data-id="${p.id}" data-tab="v:${v.id}" data-ctx="savedview" data-vid="${v.id}">${ic('list-filter', 14)}${esc(v.name)}</a>`).join('')}
        <button class="tab" data-a="saveView" data-id="${p.id}" data-tip="Save current filters as a view" aria-label="Save view">${ic('plus', 14)}</button>
      </nav>
    </div>
    <div class="pbody${S.ui.fx.tab ? ' fx-tab' : ''}">${body}</div>
  </div>`;
}
export function taskViewBody(type, ts, key, p, filterKey = key) {
  const v = viewOf(key);
  const addBtn = `<button class="btn btn-primary btn-sm" data-a="newTask" data-project="${p.id}">${ic('plus', 13)}New task</button>`;
  const noTasks = !tasksOf(p.id).length;
  const emptyAll = empty(
    'list-checks',
    'No tasks here',
    'Add a task to get things moving.',
    `<button class="btn btn-primary btn-sm" data-a="newTask" data-project="${p.id}">${ic('plus', 14)}Add task</button>`,
  );
  const emptyFilter = empty(
    'search-x',
    'No results found',
    'No tasks match these filters.',
    `<button class="btn btn-secondary btn-sm" data-a="clearFilters" data-key="${filterKey}">Clear filters</button>`,
  );
  if (type === 'board')
    return viewToolbar(key, { filterKey, group: false, right: addBtn, extra: boardControls(ts, key, p) }) + boardHtml(ts, key, { project: p.id });
  if (type === 'list')
    return (
      viewToolbar(key, { filterKey, right: addBtn }) +
      `<div class="list-wrap">${noTasks && v.group === 'phase' && p.phases.length ? listHtml(groupTasks(ts, 'phase', p), key, { project: p.id, keepEmpty: true }) : noTasks ? emptyAll : !ts.length ? emptyFilter : listHtml(groupTasks(ts, v.group, p), key, { project: p.id })}</div>`
    );
  if (type === 'table') return viewToolbar(key, { filterKey, cols: true, right: addBtn }) + (noTasks ? emptyAll : tableHtml(ts, key, p, filterKey));
  if (type === 'calendar') return viewToolbar(key, { filterKey, group: false, right: addBtn }) + calendarHtml(ts, { key, project: p.id, events: true });
  if (type === 'timeline') return viewToolbar(key, { filterKey, group: false, right: addBtn, extra: tlControls(key, p, ts) }) + timelineHtml(ts, key, p);
  return page404();
}
