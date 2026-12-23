/* ---------- server connection: load, save changes, pick up other people's ---------- */
import { DEFAULT_PREFS, S } from './store.js';
import { clone, diff, patch } from './diff.js';
import { newDay } from './utils.js';

const POLL_MS = 5000;
/* Computed by the server: never sent, always taken from it. */
const SERVER_FIELDS = ['updated', 'completedAt', 'prevStatus', 'attachments', 'last', 'seq', 'private', 'prs', 'used'];
const USER_FIELDS = ['projOrder', 'recentSearches', 'notifPrefs'];

let base = null; // the workspace as the server last confirmed it
let version = 0;
let saving = null;
let timer;
let stale = false; // new data is in memory but not on screen, because someone is typing
let ui = { render() {}, toast() {} };
export const connectUi = o => (ui = o);

export async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || 'The server is not responding'), { status: res.status });
  return out;
}

/* The local workspace as one document. `user` is a view over the places the app keeps personal settings. */
const doc = () => ({
  ...S.data,
  user: { prefs: S.prefs, views: S.views, collapsed: S.ui.collapsed, ...Object.fromEntries(USER_FIELDS.map(k => [k, S.data[k]])) },
});
function fromServer(s) {
  return { ...s, user: { ...s.user, prefs: { ...DEFAULT_PREFS, ...s.user.prefs } } };
}
function putUser(u) {
  S.prefs = u.prefs;
  S.views = u.views;
  S.ui.collapsed = u.collapsed;
  for (const k of USER_FIELDS) S.data[k] = u[k];
}
function sortFeeds() {
  for (const c of ['activity', 'files', 'baselines', 'notifs']) S.data[c].sort((a, b) => b.at - a.at);
  S.data.comments.sort((a, b) => a.at - b.at);
}
/* Brings local state up to `next` without losing edits that are not saved yet. */
function merge(next) {
  const ops = diff(base, next);
  const d = doc();
  patch(d, ops, base);
  putUser(d.user);
  if (next.former) S.data.former = next.former;
  sortFeeds();
  base = next;
  if (ops.length) stale = true;
}
const typing = () => {
  const a = document.activeElement;
  return !!(
    S.ui.modals.length ||
    S.ui.pop ||
    S.ui.palette ||
    document.querySelector('.dragging') ||
    a?.isContentEditable ||
    a?.matches?.('textarea, select, input:not([type=checkbox])')
  );
};
function refresh() {
  if (!stale || typing()) return;
  stale = false;
  ui.render();
}

export async function load() {
  const { user, v, ...data } = fromServer(await api('GET', '/api/state'));
  S.data = { ...data, events: [] };
  putUser(user);
  version = v;
  base = clone(doc());
  stale = false;
}

function pending() {
  if (!base) return [];
  return diff(base, doc())
    .map(o => (o.t === 'set' ? { ...o, set: Object.fromEntries(Object.entries(o.set).filter(([k]) => !SERVER_FIELDS.includes(k))) } : o))
    .filter(o => o.c !== 'activity' && (o.t !== 'set' || Object.keys(o.set).length));
}
export function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 150);
}
function signedOut() {
  base = null;
  clearTimeout(timer);
  Object.assign(S.ui, { auth: 'login', modals: [], pop: null, palette: null, drawer: null, offline: false });
  ui.render();
}
/* Sends unsaved changes. Resolves to true once everything is on the server. */
export async function flush() {
  clearTimeout(timer);
  while (saving) await saving;
  const ops = pending();
  if (!ops.length) return true;
  const sent = clone(doc());
  let ok = false;
  saving = api('POST', '/api/sync', { ops }).then(
    r => {
      base = sent;
      accept(r);
      ok = true;
      if (S.ui.offline) {
        S.ui.offline = false;
        ui.render();
        ui.toast('Reconnected. All changes are saved.');
      }
    },
    e => rejected(e),
  );
  await saving;
  saving = null;
  if (ok && pending().length) return flush();
  return ok;
}
async function rejected(e) {
  if (e.status === 401) {
    signedOut();
    ui.toast('Your session ended. Sign in again.', { kind: 'err' });
  } else if (e.status >= 400 && e.status < 500) {
    // Refused: show what the server has instead of a change that was never saved.
    ui.toast(`${e.message}. The change was undone.`, { kind: 'err', ms: 6000 });
    const next = await api('GET', '/api/state').catch(() => null);
    if (!next) return;
    base = clone(doc());
    version = next.v;
    merge(fromServer(next));
    ui.render();
  } else {
    timer = setTimeout(flush, 4000);
    if (!S.ui.offline) {
      S.ui.offline = true;
      ui.render();
    }
  }
}
/* `base` with some rows replaced, added or (row: null) removed. */
function withRows(rows) {
  const next = { ...base };
  for (const [c, list] of Object.entries(Object.groupBy(rows, r => r.c))) {
    const by = new Map(next[c].map(x => [x.id, x]));
    for (const { id, row } of list) row ? by.set(id, row) : by.delete(id);
    next[c] = [...by.values()];
  }
  return next;
}
/* Applies the rows a write returned. */
export function accept({ v, used, rows }) {
  const next = withRows(rows);
  next.ws = { ...next.ws, used };
  if (v === version + 1) version = v; // otherwise someone else wrote too; the next poll fetches it
  merge(next);
  refresh();
}
export async function poll() {
  if (!base || saving) return;
  const at = version;
  try {
    const s = await api('GET', `/api/state?since=${at}`);
    if (s.user && base && !saving && version === at) {
      version = s.v;
      const { rows, v, ...rest } = s; // without rows it is the whole workspace
      merge(fromServer(rows ? { ...withRows(rows), ...rest } : rest));
    }
  } catch (e) {
    if (e.status === 401) signedOut();
  }
  refresh();
}
export function startPolling() {
  setInterval(() => {
    if (newDay()) stale = true;
    if (document.visibilityState === 'visible') poll();
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? poll() : flush()));
  addEventListener('beforeunload', e => {
    if (pending().length) {
      flush();
      e.preventDefault();
    }
  });
}
export const signOut = async () => {
  if (!(await flush())) return ui.toast("You're offline and have unsaved changes. Try again when you're back online.", { kind: 'err' });
  await api('POST', '/api/auth/logout');
  base = null;
  history.replaceState(null, '', location.pathname); // the next person starts on their own page
  location.reload(); // nothing of this account stays in memory
};

/* Undo: remembers one change and can reverse just that change, leaving anything newer alone. */
let open = null;
export const snapshot = () => (open = { before: clone(doc()) });
export function sealSnapshot() {
  if (open) open.after = clone(doc());
  open = null;
}
export function restore(snap) {
  const d = doc();
  patch(d, diff(snap.after, snap.before));
  putUser(d.user);
  sortFeeds();
  save();
  ui.render();
}

/* Uploads one file with progress, after saving anything it depends on. */
export async function upload(file, { project, task, type, folder }, onProgress) {
  if (!(await flush())) throw new Error("You're offline");
  const q = new URLSearchParams({ project, name: file.name, type, ...(task && { task }), ...(folder && { folder }) });
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/files?' + q);
    x.upload.onprogress = e => onProgress(Math.round((e.loaded / Math.max(e.total, 1)) * 100));
    x.onerror = () => reject(new Error('the connection was lost'));
    x.onload = () => {
      let r = {};
      try {
        r = JSON.parse(x.responseText);
      } catch {
        /* a proxy may answer with HTML; the status decides below */
      }
      if (x.status !== 200) return reject(new Error(r.error || `the server answered ${x.status}`));
      if (base) accept(r);
      resolve();
    };
    x.send(file);
  });
}
