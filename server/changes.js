/* What changed for one person since a version they have. */
import crypto from 'node:crypto';

const IDLE = 36e5;
const SINGLES = ['v', 'me', 'ws', 'former', 'user'];

/* For each person this remembers a hash of every row they could see and the version it last differed at. Comparing what
   they see, rather than logging writes, also covers rows that appear or vanish when access changes. */
export function createChanges(domain) {
  const people = new Map();
  function look(u) {
    const s = domain.state(u);
    let p = people.get(u.id);
    // A lower version means the database was put back from a backup.
    if (!p || p.v > s.v) people.set(u.id, (p = { from: s.v, rows: new Map() }));
    const rows = new Map();
    const now = [];
    for (const [c, list] of Object.entries(s)) {
      if (SINGLES.includes(c)) continue;
      for (const row of list) {
        const k = `${c}:${row.id}`;
        const hash = crypto.hash('sha1', JSON.stringify(row), 'base64');
        const old = p.rows.get(k);
        const v = old?.hash === hash ? old.v : s.v;
        rows.set(k, { hash, v });
        now.push({ c, id: row.id, v, row });
      }
    }
    for (const [k, old] of p.rows)
      if (!rows.has(k)) {
        const v = old.hash ? s.v : old.v;
        rows.set(k, { hash: null, v });
        const i = k.indexOf(':');
        now.push({ c: k.slice(0, i), id: k.slice(i + 1), v, row: null });
      }
    Object.assign(p, { rows, v: s.v, used: Date.now() });
    return { s, p, now };
  }
  return {
    /* Everything, or with a `since` this server still knows about, only the rows that differ from then. */
    since(u, since) {
      const { s, p, now } = look(u);
      if (!(since >= p.from && since <= s.v)) return s;
      return { ...Object.fromEntries(SINGLES.map(k => [k, s[k]])), rows: now.filter(r => r.v > since).map(({ v, ...r }) => r) };
    },
    forget() {
      for (const [id, p] of people) if (Date.now() - p.used > IDLE) people.delete(id);
    },
  };
}
