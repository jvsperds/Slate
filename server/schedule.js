/* Automatic scheduling: a task starts on the first working day after its blockers end, plus their lag, and keeps its length. */
import { addWorkdays, workdayNo } from '../src/core/workdays.js';

/* The new dates of every task that has to move: [{ id, start, due }]. Done and archived tasks stay where they are.
   `off` is a Set of holiday dates. */
export function schedule(tasks, off = new Set()) {
  const by = new Map(tasks.map(t => [t.id, t]));
  const seen = new Set();
  const out = [];
  const place = t => {
    if (seen.has(t.id)) return; // also ends a loop saved before loops were refused
    seen.add(t.id);
    const blockers = t.deps.map(d => by.get(d)).filter(Boolean);
    blockers.forEach(place);
    const start = blockers
      .map(b => by.get(b.id))
      .filter(b => b.due)
      .map(b => addWorkdays(b.due, 1 + (t.lags?.[b.id] || 0), off))
      .sort()
      .at(-1);
    if (!t.auto || t.archived || t.status === 'done' || !start) return;
    const days = t.start && t.due ? workdayNo(t.due, off) - workdayNo(t.start, off, true) + 1 : 1;
    const moved = { id: t.id, start, due: addWorkdays(start, days - 1, off) };
    if (moved.start === t.start && moved.due === t.due) return;
    by.set(t.id, { ...t, ...moved });
    out.push(moved);
  };
  tasks.forEach(place);
  return out;
}
