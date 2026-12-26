/* TOOLTIP: one for every [data-tip], placed over the page. Drawn inside its control, a scrolling column or a card cut it off. */
let tip = null;
let at = null;

export function hideTip() {
  tip?.remove();
  at = null;
}
function show(el) {
  if (el === at) return;
  hideTip();
  if (!el || (document.querySelector('.pop') && !el.closest('.pop'))) return; // an open menu matters more
  at = el;
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'tip';
    tip.setAttribute('aria-hidden', 'true'); // the control has its own label
  }
  tip.textContent = el.dataset.tip;
  document.body.append(tip);
  const r = el.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = tip;
  const right = el.dataset.tipPos === 'right';
  const x = right ? r.right + 8 : r.left + (r.width - w) / 2;
  const y = right ? r.top + (r.height - h) / 2 : r.bottom + 6 + h > innerHeight - 8 ? r.top - 6 - h : r.bottom + 6;
  tip.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  tip.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
}
const tipped = e => e.target.closest?.('[data-tip]') || null;
// Moving counts too: after a scroll the pointer can already be on the control.
const hovers = globalThis.matchMedia?.('(hover: hover)');
for (const type of ['mouseover', 'mousemove']) document.addEventListener(type, e => hovers.matches && show(tipped(e)));
document.addEventListener('mouseout', e => !e.relatedTarget && hideTip()); // the pointer left the window
document.addEventListener('focusin', e => show(e.target.matches(':focus-visible') ? tipped(e) : null));
document.addEventListener('focusout', hideTip);
document.addEventListener('scroll', hideTip, true);
// The pointer is still on the control after a press, so keep `at`: the tooltip stays away until it leaves.
document.addEventListener('pointerdown', () => tip?.remove(), true);
document.addEventListener('keydown', e => e.key === 'Escape' && hideTip(), true);
