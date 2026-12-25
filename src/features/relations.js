/* Relations between tasks: the section in the task drawer and the menu that adds one. */
import { esc } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { RELS } from '../core/constants.js';
import { D, S, allTasks, task } from '../core/store.js';
import { stIcon } from '../ui/helpers.js';

/* Every relation of a task, from both sides: { name, t: the other task, on: the task it is stored on, type }. */
export const relationsOf = t => [
  ...D()
    .tasks.filter(x => x.deps.includes(t.id))
    .map(x => ({ name: 'Blocks', t: x })),
  ...t.rels.map(r => ({ name: RELS[r.type].name, t: task(r.task), on: t.id, type: r.type })).filter(r => r.t),
  ...D().tasks.flatMap(x => x.rels.filter(r => r.task === t.id).map(r => ({ name: RELS[r.type].back, t: x, on: x.id, type: r.type }))),
];
export function relationsHtml(t) {
  const list = relationsOf(t);
  return `<div class="dsec"><div class="dsec-h"><h3>Relations</h3><span class="cnt num">${list.length}</span><div class="acts"><button class="btn btn-sm btn-ghost" data-a="pop" data-pop="rel" data-id="${t.id}">${ic('plus', 13)}Add</button></div></div>
    ${list
      .map(
        r =>
          `<div class="subt"><span class="faint" style="font-size:var(--fs-xs);width:92px;flex-shrink:0">${r.name}</span>${stIcon(r.t.status, 13)}<span class="mono faint" style="font-size:var(--fs-xs)">${r.t.key}</span><button class="s trunc" data-a="openTask" data-id="${r.t.id}">${esc(r.t.title)}</button>${
            r.on
              ? `<button class="ibtn ibtn-xs" data-a="delRel" data-id="${r.on}" data-v="${r.on === t.id ? r.t.id : t.id}" data-k="${r.type}" aria-label="Remove relation to ${esc(r.t.title)}">${ic('x', 12)}</button>`
              : ''
          }</div>`,
      )
      .join('')}
  </div>`;
}
const KINDS = [...Object.entries(RELS).map(([k, r]) => [k, r.name]), ['includes', RELS.part.back]];
export function relationPop(p, popList) {
  const q = p.q.toLowerCase();
  const near = task(p.id).project;
  const list = allTasks()
    .filter(x => x.id !== p.id && `${x.key}  ${x.title}`.toLowerCase().includes(q))
    .sort((a, b) => (b.project === near) - (a.project === near) || b.updated - a.updated)
    .slice(0, 50);
  return `<div style="padding:var(--space-050)"><select class="select" id="rel-kind" data-in="relKind" aria-label="Kind of relation">${KINDS.map(([k, n]) => `<option value="${k}" ${(S.ui.relKind || 'relates') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>${popList(
    list.map(x => ({ id: x.id, name: `${x.key}  ${x.title}`, html: stIcon(x.status), act: 'addRel' })),
    { search: 'Find a task…' },
  )}`;
}
