/* ---------- WORKSPACE OVERVIEW ---------- */
import { MON, TODAY, addD, diffD, esc, fmtDate, iso, parse } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { STATUSES, fmtMins } from '../core/constants.js';
import { workload } from '../core/workload.js';
import { startOfWeek } from '../views/calendar.js';
import { D, allTasks, byPhase, canSee, daysOff, hashFor, isOver, mem, pColor, phaseDates, progressOf, tasksOf, visibleProjects } from '../core/store.js';
import { av, pIcon, pStatus, progBar, stIcon } from '../ui/helpers.js';

export function pageOverview() {
  const ps = visibleProjects().filter(canSee);
  const all = allTasks();
  const done = all.filter(t => t.status === 'done').length;
  const counts = STATUSES.map(s => ({ s, n: all.filter(t => t.status === s.id).length }));
  const phases = ps
    .flatMap(p => (p.phases || []).map(m => ({ ...m, p })))
    .filter(m => diffD(parse(m.end), TODAY) >= 0)
    .sort(byPhase)
    .slice(0, 6);
  const load = D()
    .members.filter(m => m.status === 'active')
    .map(m => ({ m, ts: all.filter(t => t.assignee === m.id && t.status !== 'done') }))
    .sort((a, b) => b.ts.length - a.ts.length);
  const from = startOfWeek(TODAY);
  const weeks = Array.from({ length: 8 }, (_, i) => iso(addD(from, i * 7)));
  const spent = new Map();
  for (const e of D().times) spent.set(e.task, (spent.get(e.task) || 0) + e.mins);
  const plan = workload(all, { today: iso(TODAY), weeks, off: daysOff(), tracked: id => spent.get(id) || 0 });
  const planned = load.filter(l => plan.people.has(l.m.id));
  const maxL = Math.max(...load.map(l => l.ts.length), 1);
  return `<div class="page">
    <div class="ph"><div><h1>Workspace overview</h1><p>Health of every project in ${esc(D().ws.name)}.</p></div><div class="acts"><button class="btn btn-secondary" data-a="go" data-r="timeline">${ic('chart-gantt', 14)}Timeline</button><button class="btn btn-primary" data-a="newProject">${ic('plus', 14)}New project</button></div></div>
    <div class="stats" style="margin-bottom:16px">
      <div class="stat"><span class="k">Projects</span><span class="v">${ps.length}</span><span class="d">${ps.filter(p => p.status === 'complete').length} completed</span></div>
      <div class="stat"><span class="k">Tasks</span><span class="v">${all.length}</span><span class="d">${all.length - done} open</span></div>
      <div class="stat"><span class="k">Completion rate</span><span class="v">${Math.round((done / Math.max(all.length, 1)) * 100)}%</span><span class="d">across all projects</span></div>
      <div class="stat"><span class="k">Members</span><span class="v">${D().members.length}</span><span class="d">${D().members.filter(m => m.status === 'invited').length} pending invite</span></div>
    </div>
    <div class="grid2">
      <div class="stack">
      <section class="panel"><div class="panel-h"><h2>Portfolio</h2></div>
        <div style="overflow-x:auto"><table class="perm-t" style="min-width:600px"><thead><tr><th style="padding-left:14px">Project</th><th style="text-align:left">Lead</th><th style="text-align:left">Status</th><th style="text-align:left;width:22%">Progress</th><th>Open</th><th>Overdue</th><th style="text-align:left">Due</th></tr></thead><tbody>
        ${ps
          .map(p => {
            const ts = tasksOf(p.id);
            const pr = progressOf(p.id);
            const ov = ts.filter(isOver).length;
            return `<tr style="cursor:pointer" data-a="go" data-r="project" data-id="${p.id}" data-tab="overview" data-mouse><td style="padding-left:14px"><span class="row">${pIcon(p, '', 14)}<a class="trunc" href="${hashFor('project', { id: p.id, tab: 'overview' })}" data-a="go" data-r="project" data-id="${p.id}" data-tab="overview" style="font-weight:500">${esc(p.name)}</a></span></td><td style="text-align:left"><span class="row">${av(p.lead, 'sm')}<span class="muted trunc">${esc(mem(p.lead)?.name.split(' ')[0])}</span></span></td><td style="text-align:left">${pStatus(p.status)}</td><td><span class="row">${progBar(pr, p.status === 'complete' ? 'green' : p.status === 'risk' ? 'red' : '')}<span class="num faint" style="font-size:11.5px;width:30px">${pr}%</span></span></td><td class="num">${ts.filter(t => t.status !== 'done').length}</td><td class="num" style="${ov ? 'color:var(--red)' : 'color:var(--text-3)'}">${ov}</td><td style="text-align:left" class="num muted">${fmtDate(p.due)}</td></tr>`;
          })
          .join('')}
        </tbody></table></div>
      </section>
      <section class="panel"><div class="panel-h"><h2>Planned hours per week</h2><div class="acts"><span class="faint" style="font-size:11.5px">What is left of the estimates, over 8-hour days</span></div></div>
        ${
          planned.length
            ? `<div style="overflow-x:auto"><table class="perm-t" style="min-width:600px"><thead><tr><th style="padding-left:14px">Person</th>${weeks.map(w => `<th>${MON[parse(w).getMonth()]} ${parse(w).getDate()}</th>`).join('')}<th title="Open tasks without a due date or an estimate that can be read">Unplanned</th></tr></thead><tbody>${planned
                .map(({ m }) => {
                  const { mins, unplanned } = plan.people.get(m.id);
                  const cell = (n, i) => {
                    const over = Math.round(n) > plan.fits[i];
                    const what = `${fmtMins(Math.round(n))} planned, ${fmtMins(plan.fits[i])} available`;
                    return `<td class="num" title="${what}" style="${over ? 'color:var(--red);font-weight:600' : n ? '' : 'color:var(--text-3)'}">${n ? `${Math.round(n / 6) / 10}h` : '–'}${over ? '<span class="sr"> overbooked</span>' : ''}</td>`;
                  };
                  return `<tr><td style="padding-left:14px"><button class="row" data-a="go" data-r="member" data-id="${m.id}">${av(m.id, 'sm', false)}<span class="trunc">${esc(m.name)}</span></button></td>${mins.map(cell).join('')}<td class="num ${unplanned ? '' : 'faint'}">${unplanned}</td></tr>`;
                })
                .join('')}</tbody></table></div>`
            : '<div class="panel-b faint">No open tasks are assigned</div>'
        }
      </section>
      </div>
      <div class="stack">
        <section class="panel"><div class="panel-h"><h2>Tasks by status</h2></div><div class="panel-b">
          <div class="stackbar" style="height:10px;margin-bottom:12px">${counts.map(c => `<i style="width:${(c.n / Math.max(all.length, 1)) * 100}%;background:var(--st-${c.s.id})" title="${c.s.name}: ${c.n}"></i>`).join('')}</div>
          ${counts.map(c => `<div class="row" style="height:28px;font-size:13px">${stIcon(c.s.id)}<span class="grow">${c.s.name}</span><span class="num muted">${c.n}</span><span class="num faint" style="width:36px;text-align:right">${Math.round((c.n / Math.max(all.length, 1)) * 100)}%</span></div>`).join('')}
        </div></section>
        <section class="panel"><div class="panel-h"><h2>Workload</h2><div class="acts"><span class="faint" style="font-size:11.5px">Open tasks per person</span></div></div><div class="panel-b">
          ${load
            .map(
              l =>
                `<div class="row" style="height:30px;font-size:13px;cursor:pointer" data-a="go" data-r="member" data-id="${l.m.id}">${av(l.m.id, 'sm', false)}<span style="width:96px" class="trunc">${esc(l.m.name.split(' ')[0])}</span><span class="grow" style="display:flex;height:8px;border-radius:4px;overflow:hidden;background:var(--surface-3)"><span style="display:flex;width:${(l.ts.length / maxL) * 100}%">${STATUSES.filter(
                  s => s.id !== 'done',
                )
                  .map(s => {
                    const n = l.ts.filter(t => t.status === s.id).length;
                    return n ? `<i style="display:block;flex:${n};background:var(--st-${s.id})"></i>` : '';
                  })
                  .join('')}</span></span><span class="num muted" style="width:22px;text-align:right">${l.ts.length}</span></div>`,
            )
            .join('')}
        </div></section>
        <section class="panel"><div class="panel-h"><h2>Current and next phases</h2></div><div class="panel-b">
          ${phases.map(m => `<div class="row" style="height:32px;font-size:13px;cursor:pointer" data-a="go" data-r="project" data-id="${m.p.id}" data-tab="timeline"><span class="pdot" style="--c:${pColor(m.p)}"></span><span class="grow trunc">${esc(m.name)} <span class="faint">· ${esc(m.p.name)}</span></span><span class="num muted">${phaseDates(m)}</span></div>`).join('') || '<div class="faint">No current or upcoming phases</div>'}
        </div></section>
      </div>
    </div>
  </div>`;
}
