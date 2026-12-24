/* ---------- vocab ---------- */
export const STATUSES = [
  { id: 'backlog', name: 'Backlog' },
  { id: 'todo', name: 'To Do' },
  { id: 'progress', name: 'In Progress' },
  { id: 'review', name: 'Review' },
  { id: 'done', name: 'Done' },
];
export const ST = Object.fromEntries(STATUSES.map(s => [s.id, s]));

/* Board columns. A project can have its own, each tied to a status; without them it has one per status.
   The status stays what filters, reports, the API and GitHub work with. */
const STD_COLS = STATUSES.map(s => ({ ...s, status: s.id }));
export const colsOf = p => (p?.columns?.length ? p.columns : STD_COLS);
/* The column a task is in: its own while that exists and matches its status, else the first one with its status.
   An open status with no column falls back to the nearest open one before it, else the first. */
export function colOf(p, t) {
  const cols = colsOf(p);
  const rank = s => STATUSES.findIndex(x => x.id === s);
  const open = cols.filter(c => c.status !== 'done');
  return (
    cols.find(c => c.id === t.col && c.status === t.status) ||
    cols.find(c => c.status === t.status) ||
    open.filter(c => rank(c.status) < rank(t.status)).sort((a, b) => rank(b.status) - rank(a.status))[0] ||
    open[0]
  );
}
function listError(list, what) {
  const names = list.map(x => x.name.trim().toLowerCase());
  if (names.some(n => !n)) return `Give every ${what} a name`;
  if (new Set(names).size < names.length) return `Two ${what}s have the same name`;
  if (new Set(list.map(x => x.id)).size < list.length) return `Two ${what}s have the same id`;
}
/* What is wrong with a list of columns, or nothing. */
export function columnsError(cols) {
  const problem = listError(cols, 'column');
  if (problem) return problem;
  if (cols.length && !(cols.some(c => c.status === 'done') && cols.some(c => c.status !== 'done')))
    return 'Keep at least one column for open tasks and one for Done';
}

/* Custom fields. A project lists its own; a task keeps the values in `custom`, by field id. */
export const FTYPES = {
  text: { name: 'Text', icon: 'type' },
  number: { name: 'Number', icon: 'hash' },
  date: { name: 'Date', icon: 'calendar' },
  select: { name: 'Pick one', icon: 'circle-dot', options: true },
  multi: { name: 'Pick several', icon: 'list-checks', options: true },
  check: { name: 'Checkbox', icon: 'square-check' },
  person: { name: 'Person', icon: 'user' },
  link: { name: 'Link', icon: 'link' },
};
export function fieldsError(fields) {
  const problem = listError(fields, 'field');
  if (problem) return problem;
  for (const f of fields) {
    if (!FTYPES[f.type].options) continue;
    if (!f.options?.length) return `Add at least one option to ${f.name}`;
    const wrong = listError(f.options, 'option');
    if (wrong) return `${f.name}: ${wrong}`;
  }
}
export const isDate = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
/* A value as it is stored: null when empty, undefined when it does not fit the field. Options that are gone are left out. */
export function fieldValue(f, v) {
  if (v === null || (typeof v === 'string' && !v.trim())) return null;
  const s = typeof v === 'string' && v.length <= 2000 ? v.trim() : undefined;
  switch (f.type) {
    case 'text':
    case 'person':
      return s;
    case 'number':
      return Number.isFinite(v) ? v : undefined;
    case 'date':
      return isDate(v) ? v : undefined;
    case 'check':
      return typeof v === 'boolean' ? v || null : undefined;
    case 'link':
      return s && /^https?:\/\/[^\s/]\S*$/i.test(s) ? s : undefined;
    case 'select':
      return s && (f.options.some(o => o.id === s) ? s : null);
    case 'multi': {
      if (!Array.isArray(v)) return undefined;
      const on = f.options.map(o => o.id).filter(i => v.includes(i));
      return on.length ? on : null;
    }
  }
}
export const PRIOS = [
  { id: 'urgent', name: 'Urgent', w: 4 },
  { id: 'high', name: 'High', w: 3 },
  { id: 'medium', name: 'Medium', w: 2 },
  { id: 'low', name: 'Low', w: 1 },
  { id: 'none', name: 'No priority', w: 0 },
];
export const PR = Object.fromEntries(PRIOS.map(p => [p.id, p]));
/* Names of colour tokens, so labels follow the theme. */
export const LABEL_COLORS = ['gray', 'blue', 'violet', 'teal', 'green', 'amber', 'orange', 'red', 'rose'];
export const PSTAT = {
  planning: { name: 'Planning', c: 'var(--gray)' },
  active: { name: 'In Progress', c: 'var(--blue)' },
  risk: { name: 'At Risk', c: 'var(--red)' },
  hold: { name: 'On Hold', c: 'var(--amber)' },
  complete: { name: 'Completed', c: 'var(--green)' },
};
export const PCOLORS = {
  indigo: '#5A67D8',
  blue: '#3B82C4',
  violet: '#8662C9',
  teal: '#23918A',
  rose: '#C54B78',
  amber: '#C48A1E',
  green: '#3D8E5F',
  slate: '#6B7280',
};
export const PICONS = [
  'globe',
  'smartphone',
  'megaphone',
  'rocket',
  'component',
  'building-2',
  'layout-grid',
  'palette',
  'code',
  'briefcase',
  'target',
  'layers',
  'zap',
  'heart',
  'folder',
  'sparkles',
];
export const ROLES = ['Owner', 'Admin', 'Member', 'Guest'];
export const TEAMS_SEED = [
  { id: 'design', name: 'Design', icon: 'palette', c: '#8662C9', desc: 'Product design, brand, and research' },
  { id: 'eng', name: 'Engineering', icon: 'code', c: '#3B82C4', desc: 'Web, mobile, and platform engineering' },
  { id: 'mkt', name: 'Marketing', icon: 'megaphone', c: '#C54B78', desc: 'Campaigns, content, and growth' },
  { id: 'product', name: 'Product', icon: 'target', c: '#C48A1E', desc: 'Roadmap, planning, and QA' },
];

/* ---------- shared with the server ---------- */
export const PERMS = ['Can view', 'Can comment', 'Can edit', 'Full access'];
export const RECURS = ['Daily', 'Weekly', 'Every 2 weeks', 'Monthly'];
/* Minutes in “1h 30m”, “90m”, “1.5h” or “1:30”; null when it is none of these. */
export function parseMins(text) {
  const v = text.trim().toLowerCase();
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(v);
  if (clock) return +clock[1] * 60 + +clock[2] || null;
  const m = /^(?:(\d+(?:[.,]\d+)?)\s*h)?\s*(?:(\d+)\s*m)?$/.exec(v);
  return (m && Math.round((m[1] || '0').replace(',', '.') * 60) + +(m[2] || 0)) || null;
}
export const fmtMins = n => [n >= 60 && `${Math.floor(n / 60)}h`, n % 60 && `${n % 60}m`].filter(Boolean).join(' ') || '0m';
/* The kinds of notification, and which of them are emailed until someone chooses. A due reminder and a status change are both stored as 'update'. */
export const NOTIFS = { mention: true, assign: true, comment: false, status: false, due: true };
export const mailsNotif = (prefs, type) => prefs?.[type] !== false && (prefs?.['mail_' + type] ?? NOTIFS[type]) === true;
/* Working minutes in an estimate such as “4h”, “1.5d” or “1w 2d”, with days of 8 hours and weeks of 5 days; null when it can't be read. */
export function parseEstimate(text) {
  const m = /^(?:([\d.,]+)\s*w)?\s*(?:([\d.,]+)\s*d)?\s*(?:([\d.,]+)\s*h)?\s*(?:([\d.,]+)\s*m)?$/.exec((text || '').trim().toLowerCase());
  return (m && Math.round([2400, 480, 60, 1].reduce((n, mins, i) => n + (m[i + 1] || '0').replace(',', '.') * mins, 0))) || null;
}
/* Most working days a task can wait after a blocker ends. */
export const MAX_LAG = 365;
export const EMOJIS = ['👍', '🎉', '❤️', '👀', '🚀', '✅'];
/* Storage limits are in megabytes. No file may be larger than this, whatever the workspace allows. */
export const MAX_FILE = 2048;
export const fmtMb = n => (n < 1024 ? `${n} MB` : `${+(n / 1024).toFixed(1)} GB`);
export const FILE_TYPES = ['fig', 'pdf', 'zip', 'img', 'sheet', 'doc', 'code', 'other'];
/* How one task relates to another, as stored on the first; `back` is how the other task shows it. */
export const RELS = {
  relates: { name: 'Related to', back: 'Related to' },
  duplicates: { name: 'Duplicates', back: 'Duplicated by' },
  part: { name: 'Part of', back: 'Includes' },
};
/* Next due date (yyyy-mm-dd) of a repeating task. Monthly keeps the day, clamped to shorter months. */
export function nextDue(due, recur) {
  const [y, m, d] = due.split('-').map(Number);
  const days = { Daily: 1, Weekly: 7, 'Every 2 weeks': 14 }[recur];
  const next = days ? new Date(Date.UTC(y, m - 1, d + days)) : new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
  return next.toISOString().slice(0, 10);
}
