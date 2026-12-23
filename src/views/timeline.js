/* ---------- TIMELINE ---------- */
import { $, $$, MON, MONL, TODAY, addD, diffD, esc, fmtDate, iso, parse } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { S, allTasks, canSee, pColor, proj, stepsOf, task, taskProg, tasksOf, visibleProjects } from '../core/store.js';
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
const depPath = (x1, y1, x2, y2) => {
  const mx = Math.max(x1 + 10, x2 - 10);
  const line = `M${x1} ${y1} C ${mx} ${y1}, ${Math.min(x1 + 10, x2 - 10)} ${y2}, ${x2 - 1} ${y2}`;
  return `<path class="hit" d="${line}"/><path d="${line}" fill="none" stroke="var(--text-3)" stroke-width="1.3" stroke-dasharray="${x2 < x1 ? '3 3' : ''}"/><path d="M${x2 - 6} ${y2 - 3.5} L${x2 - 1} ${y2} L${x2 - 6} ${y2 + 3.5}" fill="none" stroke="var(--text-3)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`;
};
/* Places a bar while it is dragged, with its label and its dependency lines. */
export function placeBar(b, left, width) {
  b.style.left = left + 'px';
  b.style.width = width + 'px';
  const lbl = b.nextElementSibling;
  if (lbl?.matches('.bar-lbl')) lbl.style.left = left + width + 8 + 'px';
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
export function tlControls(p) {
  const b = p && shownBaseline(p.id);
  const open = p ? tasksOf(p.id).filter(t => t.deps.length && t.status !== 'done') : [];
  const auto = open.length > 0 && open.every(t => t.auto);
  return `<div class="seg" style="margin-left:4px">${[
    ['week', 'Weeks'],
    ['month', 'Months'],
  ]
    .map(([k, n]) => `<button class="${S.ui.tlZoom === k ? 'on' : ''}" data-a="set" data-k="tlZoom" data-v="${k}">${n}</button>`)
    .join('')}</div>
  <select class="select" style="height:26px;width:auto;font-size:12px;margin-left:4px" data-in="tlGroup" aria-label="Group by">${[
    ['status', 'Group: Status'],
    ['assignee', 'Group: Assignee'],
    ['project', 'Group: Project'],
    ['milestone', 'Group: Milestone'],
    ['none', 'No grouping'],
  ]
    .map(([k, n]) => `<option value="${k}" ${S.ui.tlGroup === k ? 'selected' : ''}>${n}</option>`)
    .join('')}</select>
  <button class="btn btn-ghost" data-a="tlToday">${ic('crosshair', 14)}Today</button>${
    p
      ? `<button class="btn btn-ghost ${auto ? 'on' : ''}" data-a="autoAll" data-project="${p.id}" aria-pressed="${auto}" data-tip="Start every task after its last blocker ends">${ic('calendar-clock', 14)}Auto-schedule</button>
  <select class="select" style="height:26px;width:auto;max-width:200px;font-size:12px" data-in="baseline" data-project="${p.id}" aria-label="Compare with a baseline"><option value="">No baseline</option>${baselinesOf(
    p.id,
  )
    .map(x => `<option value="${x.id}" ${x === b ? 'selected' : ''}>Compare: ${esc(x.name)}</option>`)
    .join(
      '',
    )}<option value="new">Save a baseline…</option></select>${b ? `<button class="btn btn-ghost" data-a="showBaseline" data-id="${b.id}">${ic('git-compare', 14)}${plural(countChanges(changesSince(b)), 'change')}</button>` : ''}`
      : ''
  }`;
}
export function timelineHtml(ts, key, p) {
  const dw = S.ui.tlZoom === 'week' ? 32 : 11;
  const rs = startOfWeek(addD(TODAY, S.ui.tlZoom === 'week' ? -21 : -56));
  const nDays = S.ui.tlZoom === 'week' ? 7 * 13 : 7 * 34;
  const X = ds => diffD(parse(ds), rs) * dw;
  const g = S.ui.tlGroup;
  const groups = groupTasks(
    ts.filter(t => t.due),
    g === 'project' && p ? 'status' : g,
    p,
  ).filter(G => G.tasks.length);
  const rows = [];
  const ms = p
    ? p.milestones || []
    : visibleProjects()
        .filter(canSee)
        .flatMap(q => (q.milestones || []).map(m => ({ ...m, p: q })));
  if (ms.length) rows.push({ type: 'ms' });
  groups.forEach(G => {
    if (g !== 'none') rows.push({ type: 'g', G });
    G.tasks.sort((a, b) => ((a.start || a.due) > (b.start || b.due) ? 1 : -1)).forEach(t => rows.push({ type: 't', t }));
  });
  const RH = 36;
  const H = rows.length * RH;
  const W = nDays * dw;
  const rowY = {};
  rows.forEach((r, i) => {
    if (r.type === 't') rowY[r.t.id] = i * RH + RH / 2;
  });
  // header
  let months = [],
    cm = null;
  for (let i = 0; i < nDays; i++) {
    const d = addD(rs, i);
    const k = d.getMonth() + '-' + d.getFullYear();
    if (k !== cm) {
      months.push({ d, i, n: 0 });
      cm = k;
    }
    months[months.length - 1].n++;
  }
  const days =
    S.ui.tlZoom === 'week'
      ? Array.from({ length: nDays }, (_, i) => {
          const d = addD(rs, i);
          return `<div style="width:${dw}px" class="${diffD(d, TODAY) === 0 ? 'today' : ''}">${d.getDate()}</div>`;
        }).join('')
      : Array.from({ length: nDays / 7 }, (_, i) => {
          const d = addD(rs, i * 7);
          return `<div style="width:${dw * 7}px">${MON[d.getMonth()]} ${d.getDate()}</div>`;
        }).join('');
  const weekend =
    S.ui.tlZoom === 'week'
      ? Array.from({ length: nDays }, (_, i) => {
          const d = addD(rs, i);
          return d.getDay() === 0 || d.getDay() === 6 ? `<div class="tl-we" style="left:${i * dw}px;width:${dw}px"></div>` : '';
        }).join('')
      : '';
  const glines = Array.from({ length: nDays / 7 }, (_, i) => `<div class="tl-gl" style="left:${i * 7 * dw}px"></div>`).join('');
  const before = new Map((p && shownBaseline(p.id)?.items.map(i => [i.id, i])) || []);
  /* Where the baseline had the task, when that is not where it is now. */
  const wasBar = (t, y) => {
    const b = before.get(t.id);
    if (!b?.due || (b.due === t.due && b.start === t.start)) return '';
    const s = b.start || b.due;
    return `<div class="bar-was" style="left:${X(s)}px;top:${y + 32}px;width:${(diffD(parse(b.due), parse(s)) + 1) * dw}px" title="Baseline: ${fmtDate(s)} → ${fmtDate(b.due)}"></div>`;
  };
  const bars = rows
    .map((r, i) => {
      const y = i * RH;
      if (r.type === 'g') return `<div class="tl-rowbg g" style="top:${y}px"></div>`;
      if (r.type === 'ms') return `<div class="tl-rowbg" style="top:${y}px"></div>` + msLane(ms, X, dw, y);
      const t = r.t;
      const pp = proj(t.project);
      const s = barStart(t);
      const x = X(s);
      const w = Math.max(dw, (diffD(parse(t.due), parse(s)) + 1) * dw);
      const c = g === 'status' || g === 'none' ? pColor(pp) : `var(--st-${t.status})`;
      const inside = w > 110;
      return `<div class="tl-rowbg" style="top:${y}px"></div><div class="bar ${t.status === 'done' ? 'done' : ''}" style="--c:${c};left:${x}px;top:${y + 7}px;width:${w}px" data-bar="${t.id}" data-dw="${dw}" data-a="openTask" data-id="${t.id}" data-ctx="task" title="${esc(t.title)} · ${fmtDate(s)} → ${fmtDate(t.due)}${t.auto ? ' · scheduled automatically' : ''}"><span class="pf" style="--p:${taskProg(t)}%"></span>${inside ? `${av(t.assignee, 'sm', false)}<span class="trunc">${esc(t.title)}</span>` : ''}<i class="bar-h" data-edge="start"></i><i class="bar-h" data-edge="due"></i><i class="bar-dot" data-link title="Drag or click to block another task"></i></div>${inside ? '' : `<div class="bar-lbl" style="left:${x + w + 8}px;top:${y + 10}px">${esc(t.title)}</div>`}${wasBar(t, y)}`;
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
          return `<g data-from="${d}" data-to="${t.id}" data-a="depMenu" data-ctx="dep" data-id="${t.id}" data-vid="${d}" tabindex="-1" data-at="${x1} ${y1} ${x2} ${y2}">${depPath(x1, y1, x2, y2)}</g>`;
        }),
    )
    .join('');
  const left = rows
    .map(r => {
      if (r.type === 'ms') return `<div class="tl-row g">${ic('diamond', 12)}Milestones<span class="faint" style="font-weight:500">${ms.length}</span></div>`;
      if (r.type === 'g')
        return `<div class="tl-row g">${r.G.html || ''}<span class="trunc">${esc(r.G.name)}</span><span class="faint" style="font-weight:500">${r.G.tasks.length}</span></div>`;
      const t = r.t;
      const steps = stepsOf(t);
      return `<div class="tl-row" data-a="openTask" data-id="${t.id}">${stIcon(t.status, 13)}<span class="trunc grow" style="${t.status === 'done' ? 'color:var(--text-3)' : ''}">${esc(t.title)}</span>${steps.total ? `<span class="faint num" style="font-size:11px">${steps.done}/${steps.total}</span>` : ''}${av(t.assignee, 'sm')}</div>`;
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
  return `<div class="tl" data-tl-today="${todayX}" data-tl-key="${key}">
    <div class="tl-left"><div class="tl-head">Task</div><div class="tl-rows" id="tl-rows">${left}<div style="height:40px"></div></div></div>
    <div class="tl-right" id="tl-right" data-keep="tl:${key}:${S.ui.tlZoom}">
      <div class="tl-head" style="width:${W}px"><div class="tl-months">${months.map(m => `<div style="width:${m.n * dw}px"><span>${monthLabel(m.d, m.n * dw)}</span></div>`).join('')}</div><div class="tl-days">${days}</div></div>
      <div class="tl-grid" style="width:${W}px;height:${H + 40}px">
        ${weekend}${glines}
        <div class="tl-today" style="left:${todayX + dw / 2}px" title="Today"></div>
        ${bars}
        <svg class="tl-deps" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${deps}<g class="tl-aim"></g></svg>
      </div>
    </div>
    <div class="tl-hint" role="status"></div>
  </div>`;
}
/* Milestone lane: one diamond per date (same-day milestones merge), and each label may only use
   the room up to the next diamond. Long names are cut with an ellipsis, cramped ones show just the
   diamond; the full name and date are always in the hover tooltip. Labels never overlap. */
export function msLane(ms, X, dw, y) {
  const byDate = {};
  ms.forEach(m => (byDate[m.date] ||= []).push(m));
  const pts = Object.entries(byDate)
    .sort(([a], [b]) => (a > b ? 1 : -1))
    .map(([date, list]) => ({ date, list, x: X(date) + dw / 2 }));
  return pts
    .map((pt, i) => {
      const room = (pts[i + 1] ? pts[i + 1].x : Infinity) - pt.x - 24;
      const first = pt.list[0];
      const name = first.name + (pt.list.length > 1 ? ` +${pt.list.length - 1}` : '');
      const tip = pt.list.map(m => m.name + (m.p ? ` (${m.p.name})` : '')).join(' · ') + ' · ' + fmtDate(pt.date);
      const label = room >= 28 ? `<span class="ms-l" style="max-width:${Number.isFinite(room) ? Math.round(room) + 'px' : 'none'}">${esc(name)}</span>` : '';
      return `<div class="ms-w" style="left:${pt.x - 6}px;top:${y + 9}px" data-tip="${esc(tip)}" tabindex="0" aria-label="Milestone: ${esc(tip)}"><span class="ms" style="${first.p ? `background:${pColor(first.p)}` : ''}"></span>${label}</div>`;
    })
    .join('');
}
export function tlAfter() {
  const r = $('#tl-right'),
    l = $('#tl-rows');
  if (!r || !l) return;
  r.onscroll = () => {
    l.scrollTop = r.scrollTop;
  };
  l.scrollTop = r.scrollTop;
  showLink();
  const k = $('.tl').dataset.tlKey + S.ui.tlZoom;
  S.ui.tlInit = S.ui.tlInit || {};
  if (!S.ui.tlInit[k]) {
    S.ui.tlInit[k] = 1;
    r.scrollLeft = Math.max(0, +$('.tl').dataset.tlToday - 160);
  }
}
export function pageWsTimeline() {
  const key = 'tl';
  const v = viewOf(key);
  if (!S.ui._tlWsInit) {
    S.ui._tlWsInit = 1;
    S.ui.tlGroup = 'project';
  }
  return `<div class="page flush"><div class="ph"><div><h1>Timeline</h1><p>Schedules, dependencies, and milestones across projects.</p></div></div>
  ${viewToolbar(key, { group: false, extra: tlControls() })}${timelineHtml(applyView(allTasks(), v), key, null)}</div>`;
}
