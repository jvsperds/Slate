/* What differs between a saved baseline and the tasks as they are now. `tasks` includes archived ones: archiving is not removing. */
const COMPARED = ['title', 'status', 'assignee', 'start', 'due'];

export function compareBaseline(items, tasks) {
  const now = new Map(tasks.map(t => [t.id, t]));
  const was = new Set(items.map(i => i.id));
  const end = list => list.map(t => t.due).filter(Boolean).sort().at(-1) || null; // prettier-ignore
  return {
    added: tasks.filter(t => !was.has(t.id) && !t.archived),
    removed: items.filter(i => !now.has(i.id)),
    changed: items
      .filter(i => now.has(i.id))
      .map(i => ({ was: i, now: now.get(i.id), fields: COMPARED.filter(k => (i[k] ?? null) !== (now.get(i.id)[k] ?? null)) }))
      .filter(c => c.fields.length),
    finish: { was: end(items), now: end(tasks.filter(t => !t.archived || was.has(t.id))) },
  };
}
