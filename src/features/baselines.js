/* ---------- BASELINES: what changed since a saved plan ---------- */
import { ago, diffD, esc, fmtDate, parse } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { ST } from '../core/constants.js';
import { compareBaseline } from '../core/baseline.js';
import { D, S, mem } from '../core/store.js';

export const baselinesOf = pid => D().baselines.filter(b => b.project === pid);
/* The baseline the timeline of `pid` is compared with, if any. */
export const shownBaseline = pid => baselinesOf(pid).find(b => b.id === S.ui.baseline);
export const changesSince = b =>
  compareBaseline(
    b.items,
    D().tasks.filter(t => t.project === b.project),
  );
export const countChanges = d => d.added.length + d.removed.length + d.changed.length;

const NAMES = { title: 'Title', status: 'Status', assignee: 'Assignee', start: 'Start', due: 'Due' };
const show = (k, v) => (!v ? 'none' : k === 'status' ? ST[v]?.name || v : k === 'assignee' ? mem(v)?.name || 'someone' : k === 'title' ? `“${v}”` : fmtDate(v));
const shift = (from, to) => {
  if (!from || !to || from === to) return '';
  const n = diffD(parse(to), parse(from));
  return ` (${Math.abs(n)} day${Math.abs(n) > 1 ? 's' : ''} ${n > 0 ? 'later' : 'earlier'})`;
};

export function baselineModal(m, H) {
  const b = D().baselines.find(x => x.id === m.id);
  if (!b) return H('Baseline not found');
  const d = changesSince(b);
  const row = (t, text) =>
    `<li class="bl-row"><span class="mono faint">${esc(t.key)}</span><div class="grow"><div>${esc(t.title)}</div>${text ? `<div class="muted">${text}</div>` : ''}</div></li>`;
  const sec = (name, rows) =>
    rows.length ? `<section><h3 class="eyebrow">${name} · ${rows.length}</h3><ul class="bl-list">${rows.join('')}</ul></section>` : '';
  const { was, now } = d.finish;
  return `${H(`Changes since ${esc(b.name)}`, `Saved ${ago(b.at)} by ${esc(mem(b.by)?.name || 'someone')}`)}
  <div class="modal-b">
    ${was && now && was !== now ? `<div class="alert ${now > was ? 'danger' : 'ok'}">${ic('flag', 14)}<span>The last task now ends ${fmtDate(now)} instead of ${fmtDate(was)}${shift(was, now)}.</span></div>` : ''}
    ${
      countChanges(d)
        ? sec(
            'Changed',
            d.changed.map(c =>
              row(
                c.now,
                c.fields
                  .map(
                    k => `${NAMES[k]}: ${esc(show(k, c.was[k]))} → ${esc(show(k, c.now[k]))}${k === 'start' || k === 'due' ? shift(c.was[k], c.now[k]) : ''}`,
                  )
                  .join('<br>'),
              ),
            ),
          ) +
          sec(
            'Added',
            d.added.map(t => row(t, t.due ? `Due ${fmtDate(t.due)}` : '')),
          ) +
          sec(
            'Removed',
            d.removed.map(t => row(t, t.due ? `Was due ${fmtDate(t.due)}` : '')),
          )
        : '<p class="muted" style="margin:0">Nothing has changed since this baseline.</p>'
    }
  </div>
  <div class="modal-f"><button class="btn btn-danger-ghost" data-a="delBaseline" data-id="${b.id}">Delete baseline</button><span class="sp"></span><button class="btn btn-primary" data-a="closeModal">Close</button></div>`;
}
