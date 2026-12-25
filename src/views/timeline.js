/* ---------- TIMELINE ---------- */
import { isWorkday, workdayNo } from '../core/workdays.js';
import { $, $$, MON, MONL, TODAY, addD, clamp, diffD, esc, fmtDate, iso, parse } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { D, S, allTasks, daysOff, isOver, pColor, phaseProgress, phaseStart, proj, stepsOf, task, taskProg, tasksOf, visibleProjects } from '../core/store.js';
import { av, empty, stIcon } from '../ui/helpers.js';
import { applyView, groupTasks, viewOf, viewToolbar } from '../shell/view-engine.js';
import { startOfWeek } from './calendar.js';
import { baselinesOf, changesSince, countChanges, shownBaseline } from '../features/baselines.js';

/* The first day a bar covers. A task without a usable start is one day long. */
export const barStart = t => (t.start && t.start <= t.due ? t.start : t.due);
/* A task's dates after its bar, or one `edge` of it ('start' or 'due'), is dragged by whole days. A bar never gets shorter than a day. */
export function dragDates(t, edge, days) {
  const by = d => iso(addD(parse(d), days));
  if (!edge) return { start: t.start ? by(t.start) : null, due: by(t.due) };
  const s = barStart(t);
  return edge === 'start' ? { start: [by(s), t.due].sort()[0], due: t.due } : { start: s, due: [by(t.due), s].sort()[1] };
}
/* The longest month label that fits in `w` pixels. */
export function monthLabel(d, w) {
  if (w >= 124) return `${MONL[d.getMonth()]} ${d.getFullYear()}`;
  if (w >= 84) return `${MON[d.getMonth()]} ${d.getFullYear()}`;
  return w >= 44 ? MON[d.getMonth()] : '';
}
/* What one unit of the header is called when it has `w` pixels. */
const CELLS = {
  day: { of: (d, i) => i, label: d => d.getDate() },
  week: { of: (d, i) => Math.floor(i / 7), label: d => `${MON[d.getMonth()]} ${d.getDate()}` },
  month: { of: d => d.getFullYear() * 12 + d.getMonth(), label: (d, w) => (w >= 26 ? MON[d.getMonth()] : w >= 14 ? MON[d.getMonth()][0] : '') },
  quarter: { of: d => d.getFullYear() * 4 + Math.floor(d.getMonth() / 3), label: (d, w) => (w >= 18 ? `Q${Math.floor(d.getMonth() / 3) + 1}` : '') },
  year: { of: d => d.getFullYear(), label: (d, w) => (w >= 44 ? d.getFullYear() : '') },
};
/* The upper and lower unit of the header for a day of `dw` pixels. */
export const headerUnits = dw => (dw >= 20 ? ['month', 'day'] : dw >= 6 ? ['month', 'week'] : dw >= 1 ? ['year', 'month'] : ['year', 'quarter']);
/* Splits the days from `rs` into runs of the same `unit`: [{ d, i, n }], from day `i` for `n` days. */
function headerCells(unit, rs, nDays) {
  const cells = [];
  let last;
  for (let i = 0; i < nDays; i++) {
    const d = addD(rs, i);
    const k = CELLS[unit].of(d, i);
    if (k !== last) cells.push({ d, i, n: 0 });
    last = k;
    cells.at(-1).n++;
  }
  return cells;
}
/* How many working days each open task can slip before the last of them ends later: Map of id to days. Those with 0 or less are the critical path.
   `off` is a Set of holidays. */
export function slackOf(tasks, off = new Set()) {
  const open = tasks.filter(t => t.due && t.status !== 'done');
  const end = Math.max(...open.map(t => workdayNo(t.due, off)));
  const next = new Map(open.map(t => [t.id, []]));
  for (const t of open) for (const d of t.deps) next.get(d)?.push(t);
  const slack = new Map();
  const find = t => {
    if (!slack.has(t.id)) {
      slack.set(t.id, Infinity); // ends a loop saved before loops were refused
      const due = workdayNo(t.due, off);
      slack.set(t.id, Math.min(end - due, ...next.get(t.id).map(n => workdayNo(barStart(n), off, true) + find(n) - due - 1 - (n.lags?.[t.id] || 0))));
    }
    return slack.get(t.id);
  };
  open.forEach(find);
  return slack;
}
const MIN_BAR = 4; // pixels, so a day stays visible when a whole plan fits the page
const depPath = (x1, y1, x2, y2) => {
  const mx = Math.max(x1 + 10, x2 - 10);
  const line = `M${x1} ${y1} C ${mx} ${y1}, ${Math.min(x1 + 10, x2 - 10)} ${y2}, ${x2 - 1} ${y2}`;
  return `<path class="hit" d="${line}"/><path d="${line}" fill="none" stroke="var(--text-3)" stroke-width="1.3" stroke-dasharray="${x2 < x1 ? '3 3' : ''}"/><path d="M${x2 - 6} ${y2 - 3.5} L${x2 - 1} ${y2} L${x2 - 6} ${y2 + 3.5}" fill="none" stroke="var(--text-3)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`;
};
/* Places a bar while it is dragged, with its label and its dependency lines. */
export function placeBar(b, left, width) {
  b.style.left = left + 'px';
  b.style.width = Math.max(width, MIN_BAR) + 'px';
  const lbl = b.nextElementSibling;
  if (lbl?.matches('.bar-lbl')) lbl.style.left = (lbl.matches('.before') ? left - 8 : left + width + 8) + 'px';
  for (const g of $$('.tl-deps [data-at]')) {
    const [x1, y1, x2, y2] = g.dataset.at.split(' ').map(Number);
    const from = g.dataset.from === b.dataset.bar;
    if (from || g.dataset.to === b.dataset.bar) g.innerHTML = from ? depPath(left + width, y1, x2, y2) : depPath(x1, y1, left, y2);
  }
}
/* Why `from` cannot block `to`; empty if it can. */
export function linkProblem(from, to) {
  if (from.project !== to.project) return 'A task can only block tasks in its own project';
  if (to.deps.includes(from.id)) return `“${from.title}” already blocks “${to.title}”`;
  const next = [from.id];
  const seen = new Set(next);
  for (const i of next) {
    if (i === to.id) return 'These tasks would block each other';
    for (const d of task(i)?.deps || [])
      if (!seen.has(d)) {
        seen.add(d);
        next.push(d);
      }
  }
  return '';
}
/* Shows on the timeline which task is being linked, if any, and which ones it can block. */
export function showLink() {
  const tl = $('.tl');
  if (!tl) return;
  const from = S.ui.linking && $(`[data-bar="${CSS.escape(S.ui.linking)}"]`) && task(S.ui.linking);
  if (!from) S.ui.linking = null;
  tl.classList.toggle('linking', !!from);
  for (const el of $$('.tl [data-id]')) {
    el.classList.toggle('link-from', el.dataset.id === from?.id);
    el.classList.toggle('no-link', !!from && el.dataset.id !== from.id && !!linkProblem(from, task(el.dataset.id)));
  }
  $('.tl-hint').textContent = from ? `“${from.title}” blocks… Click a task, or press Esc to cancel.` : '';
  $('.tl-aim').innerHTML = '';
}
/* Draws the unfinished link from its task to the pointer. */
export function aimLink(x, y) {
  const b = $('.bar.link-from');
  if (!b) return;
  const grid = $('.tl-grid').getBoundingClientRect();
  $('.tl-aim').innerHTML = depPath(b.offsetLeft + b.offsetWidth, b.offsetTop + b.offsetHeight / 2, x - grid.left, y - grid.top);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/* How a person looks at a timeline, saved with the rest of the view. `shut` holds the collapsed groups: { group key: true }. */
export const tlOf = key => (viewOf(key).tl ||= { zoom: 'week', group: null, shut: {} });
/* A project with phases starts out nested under them. */
const tlGroupOf = (key, p) => tlOf(key).group || (!p ? 'project' : p.phases.length ? 'phase' : 'status');
const PAGE = { w: 975, h: 660 }; // what fits on a landscape page, Letter or A4, under the title
/* The zoom to draw with, and the room there is for the chart. On paper the whole plan goes on one page: `k` is how much it has to shrink.
   shortcut: a plan of more than about 90 rows runs on to more pages, as smaller text can't be read; repeat the header there if people print such plans. */
function tlFrame(key, rows) {
  if (!S.ui.printing) return { zoom: tlOf(key).zoom, k: 1, box: S.ui.tlBox || { w: 900, h: 600 } }; // tlAfter() measures it
  const k = clamp((52 + rows * 22) / PAGE.h, 1, 3);
  return { zoom: 'fit', k, box: { w: PAGE.w * k - 300, h: PAGE.h * k } };
}
/* Open tasks the timeline has no place for. */
const undatedIn = ts => ts.filter(t => !t.due && t.status !== 'done');
const flip = (k, icon, text, tip) =>
  `<button class="btn btn-ghost ${S.ui[k] ? 'on' : ''}" data-a="tlFlip" data-k="${k}" aria-pressed="${!!S.ui[k]}" data-tip="${tip}">${ic(icon, 14)}${text}</button>`;
export function tlControls(key, p, ts) {
  const { zoom } = tlOf(key);
  const b = p && shownBaseline(p.id);
  const open = p ? tasksOf(p.id).filter(t => t.deps.length && t.status !== 'done') : [];
  const undated = undatedIn(ts).length;
  const auto = open.length > 0 && open.every(t => t.auto);
  return `<div class="seg" style="margin-left:var(--space-050)">${[
    ['week', 'Weeks'],
    ['month', 'Months'],
    ['quarter', 'Quarters'],
    ['fit', 'Whole plan'],
  ]
    .map(([k, n]) => `<button class="${zoom === k ? 'on' : ''}" data-a="tlZoom" data-key="${key}" data-v="${k}">${n}</button>`)
    .join('')}</div>
  <select class="select" style="height:28px;width:auto;font-size:var(--fs-xs);margin-left:var(--space-050)" data-in="tlGroup" data-key="${key}" aria-label="Group by">${[
    ['status', 'Group: Status'],
    ['assignee', 'Group: Assignee'],
    ...(p ? [] : [['project', 'Group: Project']]),
    ['phase', 'Group: Phase'],
    ['none', 'No grouping'],
  ]
    .map(([k, n]) => `<option value="${k}" ${tlGroupOf(key, p) === k ? 'selected' : ''}>${n}</option>`)
    .join('')}</select>
  ${zoom === 'fit' ? '' : `<button class="btn btn-ghost" data-a="tlToday">${ic('crosshair', 14)}Today</button>`}${undated ? flip('tlUndated', 'calendar-off', `${undated} undated`, 'Show open tasks without a due date') : ''}${
    p
      ? `<button class="btn btn-ghost ${auto ? 'on' : ''}" data-a="autoAll" data-project="${p.id}" aria-pressed="${auto}" data-tip="Start every task after its last blocker ends">${ic('calendar-clock', 14)}Auto-schedule</button>${flip('tlCritical', 'route', 'Critical path', 'Tasks that can’t slip without moving the finish')}
  <select class="select" style="height:28px;width:auto;max-width:200px;font-size:var(--fs-xs)" data-in="baseline" data-project="${p.id}" aria-label="Compare with a baseline"><option value="">No baseline</option>${baselinesOf(
    p.id,
  )
    .map(x => `<option value="${x.id}" ${x === b ? 'selected' : ''}>Compare: ${esc(x.name)}</option>`)
    .join(
      '',
    )}<option value="new">Save a baseline…</option></select>${b ? `<button class="btn btn-ghost" data-a="showBaseline" data-id="${b.id}">${ic('git-compare', 14)}${plural(countChanges(changesSince(b)), 'change')}</button>` : ''}`
      : ''
  }<button class="ibtn ibtn-sm" data-a="tlPrint" data-tip="Print, or save as PDF" aria-label="Print, or save as PDF">${ic('printer', 14)}</button>`;
}
/* From a month before the first date to a month after the last, in whole weeks, and always some time around today.
   Just the plan itself when all of it has to fit the page.
   shortcut: stops 5 years from today, as every day is drawn; draw only the visible days if plans get longer. */
export function timelineRange(dates, zoom) {
  const at = dates.filter(Boolean).map(d => diffD(parse(d), TODAY));
  const fit = zoom === 'fit' && at.length > 0;
  const [before, after] = fit ? [Infinity, -Infinity] : { month: [-56, 182], quarter: [-90, 365] }[zoom] || [-21, 70];
  const pad = fit ? 1 : 30;
  const from = clamp(
    at.reduce((a, n) => Math.min(a, n - pad), before),
    -1826,
    1826,
  );
  const to = clamp(
    at.reduce((a, n) => Math.max(a, n + pad), after),
    -1826,
    1826,
  );
  const rs = startOfWeek(addD(TODAY, from));
  return { rs, nDays: Math.ceil((diffD(addD(TODAY, to), rs) + 1) / 7) * 7 };
}
export function timelineHtml(ts, key, p) {
  const { shut } = tlOf(key);
  const g = tlGroupOf(key, p);
  const groups = groupTasks(
    ts.filter(t => t.due || (S.ui.tlUndated && t.status !== 'done')),
    g,
    p,
  ).filter(G => G.tasks.length || G.phase);
  const rows = [];
  groups.forEach(G => {
    const gk = [g, G.project?.id, G.key].join(':');
    if (g !== 'none') rows.push({ type: 'g', G, gk, shut: !!shut[gk] });
    if (g !== 'none' && shut[gk]) return;
    // In the order of the plan, until someone picks a sort.
    const at = t => (t.due ? barStart(t) : '9999');
    if (viewOf(key).sort.f === 'manual') G.tasks.sort((a, b) => at(a).localeCompare(at(b)));
    G.tasks.forEach(t => rows.push({ type: 't', t }));
  });
  const { zoom, k, box } = tlFrame(key, rows.length);
  const fit = zoom === 'fit';
  const off = daysOff();
  // Every task counts, also those a filter hides, so filtering does not move the view.
  const dates = [
    ...(p ? tasksOf(p.id) : allTasks()).flatMap(t => (t.due ? [barStart(t), t.due] : [])),
    ...(p ? [p] : visibleProjects()).flatMap(q => [q.start, q.due, ...q.phases.flatMap(f => [f.start, f.end])]),
    ...((p && shownBaseline(p.id)?.items) || []).flatMap(i => [i.start, i.due]),
  ];
  const { rs, nDays } = timelineRange(dates, zoom);
  const dw = fit ? box.w / nDays : { month: 11, quarter: 4 }[zoom] || 32;
  const X = ds => diffD(parse(ds), rs) * dw;
  const HEAD = 52;
  const RH = fit ? clamp(Math.floor((box.h - HEAD) / Math.max(rows.length, 1)), 22, 36) : 36;
  const BH = Math.min(24, RH - 4);
  const H = rows.length * RH;
  const W = nDays * dw;
  const rowY = {};
  rows.forEach((r, i) => {
    if (r.type === 't' && r.t.due) rowY[r.t.id] = i * RH + RH / 2;
  });
  const [high, low] = headerUnits(dw);
  const top = headerCells(high, rs, nDays)
    .map(({ d, n }) => `<div style="width:${n * dw}px"><span>${high === 'month' ? monthLabel(d, n * dw) : CELLS.year.label(d, n * dw)}</span></div>`)
    .join('');
  const now = diffD(TODAY, rs);
  const named = new Map(D().ws.holidays.map(h => [h.date, h.name || 'Holiday']));
  const days = headerCells(low, rs, nDays)
    .map(
      ({ d, i, n }) =>
        `<div style="width:${n * dw}px" class="${now >= i && now < i + n ? 'today' : ''}" ${low === 'day' && named.has(iso(d)) ? `title="${esc(named.get(iso(d)))}"` : ''}>${CELLS[low].label(d, n * dw)}</div>`,
    )
    .join('');
  const weekend =
    low === 'day'
      ? Array.from({ length: nDays }, (_, i) => {
          const d = addD(rs, i);
          return !isWorkday(iso(d), off) ? `<div class="tl-we" style="left:${i * dw}px;width:${dw}px"></div>` : '';
        }).join('')
      : '';
  const glines = headerCells(low === 'day' ? 'week' : low, rs, nDays)
    .map(c => `<div class="tl-gl" style="left:${c.i * dw}px"></div>`)
    .join('');
  const before = new Map((p && shownBaseline(p.id)?.items.map(i => [i.id, i])) || []);
  const slack = p && S.ui.tlCritical ? slackOf(tasksOf(p.id), off) : null;
  const critical = id => slack?.get(id) <= 0;
  const tooLate = (a, t) => {
    const lag = t.lags?.[a.id] || 0;
    return a.due >= barStart(t) || (lag > 0 && workdayNo(barStart(t), off, true) - workdayNo(a.due, off) - 1 < lag);
  };
  /* The blockers that are not finished in time for `t` to start. */
  const lateFor = t => (t.status === 'done' ? [] : t.deps.map(task).filter(a => a?.due && a.status !== 'done' && tooLate(a, t)));
  /* What the colours and marks of a bar say, in words. */
  const notes = t =>
    [
      t.auto && 'scheduled automatically',
      isOver(t) && `${plural(diffD(TODAY, parse(t.due)), 'day')} overdue`,
      ...lateFor(t).map(a => `starts ${a.due >= barStart(t) ? `before its blocker “${a.title}” ends` : `too soon after its blocker “${a.title}”`}`),
      slack?.has(t.id) && (critical(t.id) ? 'on the critical path' : `can slip ${plural(slack.get(t.id), 'working day')}`),
    ]
      .filter(Boolean)
      .map(n => ' · ' + esc(n))
      .join('');
  /* Where the baseline had the task, when that is not where it is now. */
  const wasBar = (t, y) => {
    const b = before.get(t.id);
    if (!b?.due || (b.due === t.due && b.start === t.start)) return '';
    const s = b.start || b.due;
    return `<div class="bar-was" style="left:${X(s)}px;top:${y + RH - 4}px;width:${Math.max((diffD(parse(b.due), parse(s)) + 1) * dw, MIN_BAR)}px" title="Baseline: ${fmtDate(s)} → ${fmtDate(b.due)}"></div>`;
  };
  const bars = rows
    .map((r, i) => {
      const y = i * RH;
      if (r.type === 'g') return `<div class="tl-rowbg g" style="top:${y}px"></div>${groupBar(r.G, g, p, X, dw, y + (RH - 12) / 2)}`;
      const t = r.t;
      if (!t.due)
        return `<div class="tl-rowbg undated" style="top:${y}px" data-a="tlSchedule" data-id="${t.id}" title="Click a day to schedule it" aria-label="Schedule ${esc(t.title)} for today"></div>`;
      const pp = proj(t.project);
      const s = barStart(t);
      const x = X(s);
      const w = Math.max((diffD(parse(t.due), parse(s)) + 1) * dw, MIN_BAR);
      const c = g === 'status' || g === 'none' ? pColor(pp) : `var(--st-${t.status})`;
      const inside = w > 110;
      // At the end of the range there may only be room for the name before the bar.
      const before = x + w + 8 + t.title.length * 6.5 > W && x > W - x - w;
      const cls = [t.status === 'done' && 'done', isOver(t) && 'late', critical(t.id) && 'crit'].filter(Boolean).join(' ');
      return `<div class="tl-rowbg" style="top:${y}px"></div><div class="bar ${cls}" style="--c:${c};left:${x}px;top:${y + (RH - BH) / 2 + 1}px;width:${w}px" data-bar="${t.id}" data-dw="${dw}" data-a="openTask" data-id="${t.id}" data-ctx="task" title="${esc(t.title)} · ${fmtDate(s)} → ${fmtDate(t.due)}${notes(t)}"><span class="pf" style="--p:${taskProg(t)}%"></span>${inside ? `${av(t.assignee, 'sm', false)}<span class="trunc">${esc(t.title)}</span>` : ''}<i class="bar-h" data-edge="start"></i><i class="bar-h" data-edge="due"></i><i class="bar-dot" data-link title="Drag or click to block another task"></i></div>${inside ? '' : `<div class="bar-lbl ${before ? 'before' : ''}" style="left:${before ? x - 8 : x + w + 8}px;top:${y + RH / 2 - 8}px">${esc(t.title)}</div>`}${wasBar(t, y)}`;
    })
    .join('');
  // dependency paths
  const deps = ts
    .flatMap(t =>
      t.deps
        .filter(d => rowY[d] != null && rowY[t.id] != null)
        .map(d => {
          const a = task(d);
          const x1 = X(a.due) + dw;
          const y1 = rowY[d];
          const x2 = X(barStart(t));
          const y2 = rowY[t.id];
          const late = lateFor(t).includes(a);
          const cls = [late && 'late', critical(d) && critical(t.id) && 'crit'].filter(Boolean).join(' ');
          return `<g class="${cls}" data-from="${d}" data-to="${t.id}" data-a="depMenu" data-ctx="dep" data-id="${t.id}" data-vid="${d}" tabindex="-1" data-at="${x1} ${y1} ${x2} ${y2}">${depPath(x1, y1, x2, y2)}${late ? `<title>${esc(`“${a.title}” ends too late for “${t.title}” to start`)}</title>` : ''}</g>`;
        }),
    )
    .join('');
  const left = rows
    .map(r => {
      if (r.type === 'g')
        return `<div class="tl-row g"><button class="ibtn ibtn-xs" data-a="tlShut" data-gk="${esc(r.gk)}" aria-expanded="${!r.shut}" aria-label="${esc(r.G.name)}">${ic(r.shut ? 'chevron-right' : 'chevron-down', 13)}</button>${r.G.html || ''}<span class="trunc">${esc(r.G.name)}</span><span class="faint" style="font-weight:500">${r.G.tasks.length}</span></div>`;
      const t = r.t;
      const steps = stepsOf(t);
      return `<div class="tl-row" data-a="openTask" data-id="${t.id}">${stIcon(t.status, 13)}<span class="trunc grow" style="${t.status === 'done' ? 'color:var(--text-3)' : ''}">${esc(t.title)}</span>${isOver(t) ? `<span class="tl-late num">${diffD(TODAY, parse(t.due))}d late</span>` : ''}${steps.total ? `<span class="faint num" style="font-size:var(--fs-xs)">${steps.done}/${steps.total}</span>` : ''}${av(t.assignee, 'sm')}</div>`;
    })
    .join('');
  if (!rows.length)
    return empty(
      'chart-gantt',
      'Nothing on the timeline',
      'Give tasks a start and due date to see them here.',
      `<button class="btn btn-primary btn-sm" data-a="newTask" ${p ? `data-project="${p.id}"` : ''}>${ic('plus', 14)}New task</button>`,
    );
  const todayX = diffD(TODAY, rs) * dw;
  const open = rows.some(r => r.type === 'g' && !r.shut);
  const all = open ? 'Collapse all groups' : 'Expand all groups';
  // The names get more room at the end than the chart, which may have a scrollbar there.
  const [end, namesEnd] = fit ? [0, 0] : [40, 60];
  return `<div class="tl ${fit ? 'fit' : ''} ${slack ? 'critical' : ''}" style="--rh:${RH}px;--bh:${BH}px;--k:${k}" data-tl-today="${todayX}" data-tl-key="${key}" data-tl-start="${iso(rs)}" data-dw="${dw}">
    <div class="tl-left"><div class="tl-head"><span class="grow">Task</span>${g === 'none' ? '' : `<button class="ibtn ibtn-xs" data-a="tlAll" aria-expanded="${open}" data-tip="${all}" aria-label="${all}">${ic(open ? 'chevrons-down-up' : 'chevrons-up-down', 14)}</button>`}</div><div class="tl-rows" id="tl-rows">${left}<div style="height:${namesEnd}px"></div></div></div>
    <div class="tl-right" id="tl-right" data-keep="tl:${key}:${zoom}">
      <div class="tl-head" style="width:${W}px"><div class="tl-months">${top}</div><div class="tl-days">${days}</div></div>
      <div class="tl-grid" style="width:${W}px;height:${H + end}px">
        ${weekend}${glines}
        ${todayX >= 0 && todayX < W ? `<div class="tl-today" style="left:${todayX + dw / 2}px" title="Today"></div>` : ''}
        ${bars}
        <svg class="tl-deps" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${deps}<g class="tl-aim"></g></svg>
      </div>
    </div>
    <div class="tl-hint" role="status"></div>
  </div>`;
}
/* What a group covers: the dates of its phase, or from the first start to the last due date of its tasks. */
function groupBar({ phase: f, project, name, note, tasks, key }, g, p, X, dw, y) {
  const dated = tasks.filter(t => t.due);
  if (!f && !dated.length) return '';
  const [from, to] = f ? [phaseStart(f), f.end] : [dated.map(barStart).sort()[0], dated.map(t => t.due).sort().at(-1)]; // prettier-ignore
  const done = tasks.filter(t => t.status === 'done').length;
  const pct = f ? phaseProgress(project, f).pct : Math.round((done / tasks.length) * 100);
  const c = pColor(project || p || (g === 'project' && proj(key)));
  const x = X(from);
  return `<div class="tl-phase" ${f ? `data-phase="${f.id}" data-project="${project.id}" data-dw="${dw}"` : ''} style="--c:${c};--p:${pct}%;left:${x}px;top:${y}px;width:${Math.max(X(to) + dw - x, MIN_BAR)}px" title="${esc(name)} · ${note || `${fmtDate(from)} – ${fmtDate(to)} · ${done} of ${tasks.length} done`}${f ? ' · drag to move it with its open tasks' : ''}"></div>`;
}
/* Lines the timeline up with where it was. Returns true if it has to be drawn again to fit the page. */
export function tlAfter() {
  const r = $('#tl-right'),
    l = $('#tl-rows');
  if (!r || !l || S.ui.printing) return false;
  const key = $('.tl').dataset.tlKey;
  const { zoom } = tlOf(key);
  if (zoom === 'fit' && (S.ui.tlBox?.w !== r.clientWidth || S.ui.tlBox.h !== r.clientHeight)) {
    S.ui.tlBox = { w: r.clientWidth, h: r.clientHeight };
    return true;
  }
  // Kept as the distance from today: the first day moves when the plan does.
  const k = key + zoom;
  const today = +$('.tl').dataset.tlToday;
  S.ui.tlAt ||= {};
  r.scrollLeft = today + (S.ui.tlAt[k] ?? -160);
  r.onscroll = () => {
    l.scrollTop = r.scrollTop;
    S.ui.tlAt[k] = r.scrollLeft - today;
  };
  l.scrollTop = r.scrollTop;
  l.onscroll = () => (r.scrollTop = l.scrollTop);
  showLink();
  return false;
}
export function pageWsTimeline() {
  const key = 'tl';
  const v = viewOf(key);
  const ts = applyView(allTasks(), v);
  return `<div class="page flush"><div class="ph"><div><h1>Timeline</h1><p>Schedules, dependencies, and phases across projects.</p></div></div>
  ${viewToolbar(key, { group: false, extra: tlControls(key, null, ts) })}${timelineHtml(ts, key, null)}</div>`;
}
