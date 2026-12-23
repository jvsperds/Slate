/* ---------- icons: inlined Lucide subset (src/00-icons.js), rendered to inline svg ---------- */
import { ICONS } from 'virtual:icons';
import { esc } from './utils.js';

export const _icCache = {};
export function ic(name, size = 16, cls = '') {
  const k = name + '|' + size + '|' + cls;
  if (_icCache[k]) return _icCache[k];
  const inner = ICONS[name] || '<rect x="5" y="5" width="14" height="14" rx="3"/>';
  return (_icCache[k] =
    `<svg class="i ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`);
}
/* The mark is also public/favicon.svg; the name next to it follows the theme's text colour. */
const MARK = px =>
  `<svg width="${px}" height="${px}" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M16 2A14 14 0 0 0 2 16H8A8 8 0 0 1 16 8H24V2ZM16 30A14 14 0 0 0 30 16H24A8 8 0 0 1 16 24H8V30ZM14 12H20V18L18 20H12V14Z"/></svg>`;
export const LOGO = (h = 22) =>
  `<span class="logo" role="img" aria-label="Slate" style="font-size:${Math.round(h * 0.82)}px">${MARK(h)}<span aria-hidden="true">Slate</span></span>`;
export function wsLogo(w, px = 22) {
  return `<span class="ws-logo" style="--c:${w.c};width:${px}px;height:${px}px;font-size:${Math.max(9, Math.round(px * 0.46))}px">${esc(w.name[0])}</span>`;
}
