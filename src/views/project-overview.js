/* ---------- OVERVIEW ---------- */
import { TODAY, dayBucket, diffD, esc, fmtDate, parse } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { colOf, colsOf, fmtMins, parseEstimate } from '../core/constants.js';
import { D, TM, isOver, mem, minsOf, pColor, phaseDates, phaseProgress, phasesOf, progressOf, tasksOf } from '../core/store.js';
import { av, avStack, empty, pStatus, progBar, stIcon } from '../ui/helpers.js';
import { sortTasks } from '../shell/view-engine.js';
import { actHtml, miniRow } from '../components/task-list.js';

export function projOverview(p) {
  const ts = tasksOf(p.id);
  const pr = progressOf(p.id);
  const cnt = colsOf(p).map(c => ({ c, n: ts.filter(t => colOf(p, t).id === c.id).length }));
  const over = ts.filter(isOver);
  const soon = sortTasks(
    ts.filter(t => t.status !== 'done' && t.due),
    { f: 'due', dir: 1 },
  ).slice(0, 6);
  const acts = D()
    .activity.filter(a => a.project === p.id)
    .slice(0, 6);
  const ests = ts.map(t => parseEstimate(t.estimate) || 0);
  const unread = ts.filter((t, i) => t.status !== 'done' && !ests[i]).length;
  const sum = list => list.reduce((a, n) => a + n, 0);
  const daysLeft = p.due ? diffD(parse(p.due), TODAY) : null;
  const mix = cnt.map(({ c, n }) => `${c.name} ${n}`).join(', ');
  const inProg = ts.filter(t => t.status === 'progress').length;
  const doneN = ts.filter(t => t.status === 'done').length;
  const stat = (k, v, d, cls = '') => `<div class="stat"><span class="k">${k}</span><span class="v ${cls}">${v}</span><span class="d ${cls}">${d}</span></div>`;
  const panel = (id, title, acts, body) =>
    `<section class="panel" aria-labelledby="${id}"><div class="panel-h"><h2 id="${id}">${title}</h2><div class="acts">${acts}</div></div>${body}</section>`;
  return `<div class="page dash ov">
    <div class="ov-lead">${
      p.desc
        ? `<p class="prose">${esc(p.desc)}</p><button class="btn btn-sm btn-ghost" data-a="editProject" data-id="${p.id}">${ic('pencil', 13)}Edit</button>`
        : `<button class="btn btn-sm btn-ghost" data-a="editProject" data-id="${p.id}">${ic('pencil', 13)}Add a description</button>`
    }</div>
    <div class="stats">
      ${stat(`${ic('chart-pie', 14)}Progress`, `${pr}%`, `${doneN} of ${ts.length} tasks done`)}
      ${stat(`${ic('circle-dashed', 14)}Open tasks`, ts.length - doneN, `${inProg} in progress`)}
      ${stat(`${ic('clock-alert', 14)}Overdue`, over.length, over.length ? 'need attention' : 'all on track', over.length ? 'bad' : '')}
      ${stat(`${ic('flag', 14)}Target date`, daysLeft == null ? '–' : daysLeft >= 0 ? `${daysLeft} days` : 'Ended', p.due ? `${daysLeft >= 0 ? 'left until ' : ''}${fmtDate(p.due, true)}` : 'Not set', daysLeft != null && daysLeft < 0 && p.status !== 'complete' ? 'bad' : '')}
    </div>
    <div class="grid2">
      <div class="stack">
        ${panel(
          'h-status',
          'Tasks by status',
          `<button class="btn btn-sm btn-ghost" data-a="go" data-r="project" data-id="${p.id}" data-tab="board">Board</button>`,
          `<div class="panel-b">
            <div class="stackbar ov-bar" role="img" aria-label="Tasks by status: ${esc(mix)}">${cnt.map(({ c, n }) => `<i style="width:${(n / Math.max(ts.length, 1)) * 100}%;background:var(--st-${c.status})" title="${esc(c.name)}: ${n}"></i>`).join('')}</div>
            <div class="ov-legend">${cnt.map(({ c, n }) => `<button class="row" data-a="goFilteredList" data-id="${p.id}" data-st="${c.id}">${stIcon(c.status, 12)}<span class="muted">${esc(c.name)}</span><b class="num">${n}</b></button>`).join('')}</div>
          </div>`,
        )}
        ${panel(
          'h-soon',
          'Coming up',
          `<button class="btn btn-sm btn-ghost" data-a="go" data-r="project" data-id="${p.id}" data-tab="list">View list</button>`,
          soon.map(t => miniRow(t, { noProj: true })).join('') ||
            empty('circle-check', 'Nothing scheduled', 'Tasks with due dates will show up here.', '', 'sm'),
        )}
        ${panel(
          'h-pact',
          'Recent activity',
          `<button class="btn btn-sm btn-ghost" data-a="go" data-r="project" data-id="${p.id}" data-tab="activity">View all</button>`,
          acts.length
            ? `<div class="panel-b feed lined">${acts.map(a => actHtml(a)).join('')}</div>`
            : empty('activity', 'No activity yet', 'Changes to this project will appear here.', '', 'sm'),
        )}
      </div>
      <div class="stack">
        ${panel(
          'h-details',
          'Details',
          '',
          `<div class="panel-b"><dl class="kv">
          <dt>${ic('circle-dot', 14)}Status</dt><dd><button class="pillbtn" data-a="pop" data-pop="pstatus" data-id="${p.id}">${pStatus(p.status)}</button></dd>
          <dt>${ic('user', 14)}Lead</dt><dd><span class="pillbtn">${av(p.lead, 'sm', false)}${esc(mem(p.lead)?.name)}</span></dd>
          <dt>${ic('users', 14)}Team</dt><dd><button class="pillbtn" data-a="go" data-r="team" data-id="${p.team}">${ic(TM[p.team].icon, 13)}${esc(TM[p.team].name)}</button></dd>
          <dt>${ic('calendar', 14)}Start</dt><dd><span class="pillbtn num">${p.start ? fmtDate(p.start, true) : 'Not set'}</span></dd>
          <dt>${ic('timer', 14)}Estimated</dt><dd><span class="pillbtn num">${fmtMins(sum(ests))}</span>${unread ? `<span class="faint" style="font-size:var(--fs-xs)">${unread} open task${unread > 1 ? 's' : ''} without a readable estimate</span>` : ''}</dd>
          <dt>${ic('clock', 14)}Tracked</dt><dd><span class="pillbtn num">${fmtMins(sum(ts.map(t => minsOf(t.id))))}</span></dd>
          <dt>${ic('user-plus', 14)}Members</dt><dd><button class="pillbtn" data-a="share" data-id="${p.id}">${avStack(p.members, 6)}<span class="faint">${p.members.length}</span></button></dd>
        </dl></div>`,
        )}
        ${panel(
          'h-phases',
          'Phases',
          `<button class="btn btn-sm btn-ghost" data-a="editPhase" data-id="${p.id}">${ic('plus', 13)}Add</button>`,
          `<div class="panel-b">${
            phasesOf(p)
              .map(f => {
                const { done, total, pct } = phaseProgress(p, f);
                const c = total && done === total ? 'var(--green)' : diffD(parse(f.end), TODAY) < 0 && total ? 'var(--red)' : pColor(p);
                return `<div class="ov-phase"><button class="row ov-phase-h" data-a="editPhase" data-id="${p.id}" data-v="${f.id}"><span class="pdot" style="--c:${c}"></span><span class="grow trunc">${esc(f.name)}</span><span class="num muted">${phaseDates(f)}</span></button><button class="row ov-phase-p" data-a="goPhase" data-id="${p.id}" data-v="${f.id}" aria-label="Show the tasks of ${esc(f.name)}">${progBar(pct, total && done === total ? 'green' : '', `${f.name} progress`)}<span class="num muted">${total ? `${done} of ${total} done` : 'Add tasks'}</span></button></div>`;
              })
              .join('') || empty('flag', 'No phases yet', 'Split the project into phases to track each stage.', '', 'sm')
          }</div>`,
        )}
      </div>
    </div>
  </div>`;
}
export function projActivity(p) {
  const all = D().activity.filter(a => a.project === p.id);
  const b = {};
  all.forEach(a => (b[dayBucket(a.at)] ||= []).push(a));
  return `<div class="page" style="max-width:var(--page-narrow);padding-top:var(--space-250)">${
    all.length
      ? Object.entries(b)
          .map(([k, list]) => `<div class="day-h">${k}</div><div class="feed lined">${list.map(a => actHtml(a)).join('')}</div>`)
          .join('')
      : empty('activity', 'No activity yet', 'Changes to this project will appear here.')
  }</div>`;
}
