/* Automatic scheduling: a task starts on the first working day after its last blocker ends, and keeps its length. */
const DAY = 864e5;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const works = ms => ![0, 6].includes(new Date(ms).getUTCDay());
const nextWorkday = ms => {
  do ms += DAY;
  while (!works(ms));
  return ms;
};

/* Working days from `start` to `due`, both included; at least 1. */
function length(start, due) {
  const to = Date.parse(due);
  const from = Date.parse(start);
  const days = Math.max(Math.round((to - from) / DAY) + 1, 0);
  let n = Math.floor(days / 7) * 5;
  for (let d = from + Math.floor(days / 7) * 7 * DAY; d <= to; d += DAY) if (works(d)) n++;
  return Math.max(n, 1);
}

/* The new dates of every task that has to move: [{ id, start, due }]. Done and archived tasks stay where they are. */
export function schedule(tasks) {
  const by = new Map(tasks.map(t => [t.id, t]));
  const seen = new Set();
  const out = [];
  const place = t => {
    if (seen.has(t.id)) return; // also ends a loop saved before loops were refused
    seen.add(t.id);
    const blockers = t.deps.map(d => by.get(d)).filter(Boolean);
    blockers.forEach(place);
    const last = blockers
      .map(b => by.get(b.id).due)
      .filter(Boolean)
      .sort()
      .at(-1);
    if (!t.auto || t.archived || t.status === 'done' || !last) return;
    const start = nextWorkday(Date.parse(last));
    let end = start;
    for (let n = t.start && t.due ? length(t.start, t.due) : 1; n > 1; n--) end = nextWorkday(end);
    const moved = { id: t.id, start: iso(start), due: iso(end) };
    if (moved.start === t.start && moved.due === t.due) return;
    by.set(t.id, { ...t, ...moved });
    out.push(moved);
  };
  tasks.forEach(place);
  return out;
}
