/* ---------- change sets: what differs between two copies of the workspace ---------- */
export const COLLECTIONS = [
  'members',
  'teams',
  'labels',
  'projects',
  'tasks',
  'comments',
  'times',
  'files',
  'baselines',
  'savedViews',
  'pages',
  'activity',
  'notifs',
];
const SINGLES = ['ws', 'user'];
export const clone = v => JSON.parse(JSON.stringify(v));
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
/* A task's custom fields are compared one by one, so two people can edit different ones. null stands for a cleared one. */
const MERGED = 'custom';
const changed = (a, b) =>
  Object.fromEntries(
    Object.keys(b)
      .filter(k => !same(a[k], b[k]))
      .map(k => [k, k === MERGED && a[k] ? { ...cleared(a[k], b[k]), ...changed(a[k], b[k]) } : b[k]])
      .filter(([k, v]) => k !== MERGED || !a[k] || Object.keys(v).length),
  );
const cleared = (a, b) => Object.fromEntries(Object.keys(a).filter(k => !(k in b)).map(k => [k, null])); // prettier-ignore

/* Operations that turn `a` into `b`: { c: collection, t: 'add' | 'set' | 'del', id, set }. */
export function diff(a, b) {
  const ops = [];
  for (const c of SINGLES) {
    const set = changed(a[c], b[c]);
    if (Object.keys(set).length) ops.push({ c, t: 'set', id: 'me', set });
  }
  for (const c of COLLECTIONS) {
    const was = new Map(a[c].map(x => [x.id, x]));
    for (const x of b[c]) {
      const old = was.get(x.id);
      was.delete(x.id);
      if (old === x) continue;
      const { id, ...rest } = x;
      const set = old ? changed(old, x) : rest;
      if (!old || Object.keys(set).length) ops.push({ c, t: old ? 'set' : 'add', id, set });
    }
    for (const id of was.keys()) ops.push({ c, t: 'del', id });
  }
  return ops;
}

/* Applies operations to `doc` in place, so references held elsewhere stay valid.
   With `base`, a field that was edited since `base` keeps its local value: it is about to be saved. */
export function patch(doc, ops, base) {
  const assign = (to, set, from) => {
    for (const [k, v] of Object.entries(set)) {
      if (k === MERGED && to[k]) {
        assign(to[k], v, from && (from[k] || {}));
        for (const i of Object.keys(to[k])) if (to[k][i] === null) delete to[k][i];
      } else if (!from || same(to[k], from[k])) to[k] = clone(v);
    }
  };
  for (const { c, t, id, set } of ops) {
    if (SINGLES.includes(c)) {
      assign(doc[c], set, base?.[c]);
      continue;
    }
    const i = doc[c].findIndex(x => x.id === id);
    if (t === 'del') {
      if (i >= 0) doc[c].splice(i, 1);
    } else if (i >= 0)
      assign(
        doc[c][i],
        set,
        base?.[c].find(x => x.id === id),
      );
    else if (t === 'add') doc[c].push({ id, ...clone(set) });
  }
}
