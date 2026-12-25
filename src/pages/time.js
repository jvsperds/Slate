/* ---------- TIME REPORT ---------- */
import { TODAY, addD, esc, fmtDate, iso } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { fmtMins } from '../core/constants.js';
import { D, S, mem, proj, visibleProjects } from '../core/store.js';
import { av, empty, pIcon, progBar } from '../ui/helpers.js';
import { startOfWeek } from '../views/calendar.js';

const RANGES = { week: 'This week', lastweek: 'Last week', month: 'This month', lastmonth: 'Last month', all: 'All time', custom: 'Custom dates' };
const SHOWN = 300;
const first = n => iso(new Date(TODAY.getFullYear(), TODAY.getMonth() + n, 1));
const range = f => {
  const w = startOfWeek(TODAY);
  switch (f.range) {
    case 'week':
      return [iso(w), iso(addD(w, 6))];
    case 'lastweek':
      return [iso(addD(w, -7)), iso(addD(w, -1))];
    case 'month':
      return [first(0), iso(addD(new Date(TODAY.getFullYear(), TODAY.getMonth() + 1, 1), -1))];
    case 'lastmonth':
      return [first(-1), iso(addD(new Date(TODAY.getFullYear(), TODAY.getMonth(), 1), -1))];
    case 'custom':
      return [f.from, f.to];
  }
  return ['', ''];
};
export const timeFilter = () => (S.ui.time ||= { range: 'week', from: first(0), to: iso(TODAY), project: '', by: '', group: 'by' });
/* The entries the filters let through, newest day first, each with its task. */
export function timeRows() {
  const f = timeFilter();
  const [from, to] = range(f);
  const tasks = new Map(D().tasks.map(t => [t.id, t]));
  return D()
    .times.map(e => ({ ...e, t: tasks.get(e.task) }))
    .filter(e => e.t && (!from || e.date >= from) && (!to || e.date <= to) && (!f.project || e.t.project === f.project) && (!f.by || e.by === f.by))
    .sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
}
const GROUPS = {
  by: ['Person', e => e.by, e => `${av(e.by, 'sm', false)}${esc(mem(e.by)?.name || 'Someone')}`],
  project: ['Project', e => e.t.project, e => `${pIcon(proj(e.t.project), '', 13)}${esc(proj(e.t.project).name)}`],
  task: ['Task', e => e.task, e => `<span class="mono faint" style="font-size:var(--fs-xs)">${e.t.key}</span>${esc(e.t.title)}`],
  date: ['Day', e => e.date, e => `${ic('calendar', 14)}${fmtDate(e.date, true)}`],
};
const sum = list => list.reduce((n, e) => n + e.mins, 0);

export function pageTime() {
  const f = timeFilter();
  const rows = timeRows();
  const total = sum(rows);
  const [, keyOf, title] = GROUPS[f.group];
  const groups = [...Map.groupBy(rows, keyOf).values()];
  if (f.group !== 'date') groups.sort((a, b) => sum(b) - sum(a));
  const pick = (k, label, opts) =>
    `<select class="select" id="time-${k}" style="width:auto" data-in="timeF" data-f="${k}" aria-label="${label}">${opts.map(([v, n]) => `<option value="${v}" ${f[k] === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  const day = (k, label) =>
    `<input type="date" class="input" id="time-${k}" style="width:140px" data-in="timeF" data-f="${k}" value="${f[k]}" aria-label="${label}">`;
  let left = SHOWN;
  return `<div class="page" style="max-width:960px">
    <div class="ph"><div><h1>Time</h1><p>Time logged on tasks you can see.</p></div><div class="acts"><button class="btn btn-secondary" data-a="exportTime">${ic('download', 14)}Export CSV</button></div></div>
    <div class="row" style="gap:var(--space-100);margin-bottom:var(--space-200);flex-wrap:wrap">
      ${pick('range', 'Period', Object.entries(RANGES))}
      ${f.range === 'custom' ? day('from', 'From') + day('to', 'To') : ''}
      ${pick('project', 'Project', [['', 'All projects'], ...visibleProjects().map(p => [p.id, p.name])])}
      ${pick('by', 'Person', [['', 'Everyone'], ...D().members.map(m => [m.id, m.name])])}
      ${pick(
        'group',
        'Group by',
        Object.entries(GROUPS).map(([k, g]) => [k, 'By ' + g[0].toLowerCase()]),
      )}
      <span class="sp"></span><b class="num" style="font-size:var(--fs-lg);font-weight:600" id="time-total">${fmtMins(total)}</b>
    </div>
    ${
      groups
        .map(g => {
          const n = sum(g);
          const list = g.slice(0, Math.max(left, 0));
          left -= g.length;
          return `<section class="panel" style="margin-bottom:var(--space-150)"><div class="panel-h"><h2 class="row trunc" style="gap:var(--space-100)">${title(g[0])}</h2><div class="acts" style="gap:var(--space-150)"><span style="width:92px;display:flex">${progBar(Math.round((n / total) * 100))}</span><b class="num">${fmtMins(n)}</b></div></div>
          ${list
            .map(
              e =>
                `<div class="mini" data-a="openTask" data-id="${e.task}">${f.group === 'by' ? '' : av(e.by, 'sm')}<span class="mono faint" style="font-size:var(--fs-xs)">${e.t.key}</span><span class="tt">${esc(e.t.title)}${e.note ? ` <span class="faint">${esc(e.note)}</span>` : ''}</span><span class="faint num" style="font-size:var(--fs-xs)">${fmtDate(e.date)}</span><span class="num" style="width:64px;text-align:right">${fmtMins(e.mins)}</span></div>`,
            )
            .join('')}</section>`;
        })
        .join('') || `<div class="panel">${empty('timer', 'No time logged', 'Nothing was logged in this period. Log time from a task.')}</div>`
    }
    ${rows.length > SHOWN ? `<p class="faint">Only the first ${SHOWN} entries are listed. The totals and the export have all ${rows.length}.</p>` : ''}
  </div>`;
}
