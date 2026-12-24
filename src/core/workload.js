/* ---------- workload: how much planned work each person has per week ---------- */
import { parseEstimate } from './constants.js';
import { addWorkdays, isWorkday, workdayNo } from './workdays.js';

export const DAY_MINS = 480;
/* Spreads what is left of each open task evenly over its working days from today on; what is overdue falls on the first of them.
   `weeks` are the first days of the weeks to show, `off` is a Set of holidays, and `tracked` gives the minutes already spent on a task.
   Returns the minutes that fit in each week, and per person the minutes planned in it and the number of tasks that can't be planned. */
export function workload(tasks, { today, weeks, off, tracked }) {
  const first = isWorkday(today, off) ? today : addWorkdays(today, 1, off);
  const no = d => workdayNo(d, off, true);
  const span = weeks.map((w, i) => {
    const end = new Date(Date.parse(w) + 6 * 864e5).toISOString().slice(0, 10);
    return [i ? no(w) : Math.max(no(w), no(first)), workdayNo(end, off)];
  });
  const people = new Map();
  for (const t of tasks) {
    if (!t.assignee || t.status === 'done') continue;
    if (!people.has(t.assignee)) people.set(t.assignee, { mins: weeks.map(() => 0), unplanned: 0 });
    const p = people.get(t.assignee);
    const est = parseEstimate(t.estimate);
    if (!est || !t.due) {
      p.unplanned++;
      continue;
    }
    const start = t.start && t.start <= t.due ? t.start : t.due;
    const from = Math.max(no(start), no(first));
    const to = Math.max(workdayNo(t.due, off), from);
    const perDay = Math.max(est - tracked(t.id), 0) / (to - from + 1);
    span.forEach(([a, b], i) => (p.mins[i] += perDay * Math.max(Math.min(b, to) - Math.max(a, from) + 1, 0)));
  }
  return { fits: span.map(([a, b]) => Math.max(b - a + 1, 0) * DAY_MINS), people };
}
