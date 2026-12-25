/* ---------- DOCX: shows a Word document inside the preview dialog ---------- */
import { $ } from '../core/utils.js';

let open = null; // the document on screen, kept because every render rebuilds the dialog around it

export function mountDocx() {
  const slot = $('#docx-view');
  if (!slot) {
    open = null;
    return;
  }
  const { id } = slot.dataset;
  if (open?.id !== id) open = { id, el: load(id) };
  slot.replaceChildren(open.el);
}
function load(id) {
  const el = document.createElement('div');
  const root = el.attachShadow({ mode: 'open' }); // keeps the document's styles away from the app
  root.innerHTML = '<p style="padding:var(--space-300);margin:0">Opening the document…</p>';
  fill(id, el, root).catch(e => {
    console.error(e);
    root.innerHTML = '<p style="padding:var(--space-300);margin:0">This document can’t be shown here. Download it to open it in Word.</p>';
  });
  return el;
}
async function fill(id, el, root) {
  const [{ renderAsync }, res] = await Promise.all([import('docx-preview'), fetch(`/api/files/${id}`)]);
  if (!res.ok) throw new Error(`The server answered ${res.status}`);
  const [css, body] = [document.createElement('div'), document.createElement('div')];
  // Embedded HTML parts are left out: they are someone else's page.
  await renderAsync(await res.blob(), body, css, { useBase64URL: true, renderAltChunks: false, ignoreFonts: true });
  for (const a of body.querySelectorAll('a[href]')) {
    if (/^(https?:|mailto:)/i.test(a.getAttribute('href'))) Object.assign(a, { target: '_blank', rel: 'noopener noreferrer' });
    else a.removeAttribute('href');
  }
  const own = document.createElement('style');
  own.textContent = '.docx-wrapper{background:none!important;padding:16px!important;color:#000}';
  root.replaceChildren(css, own, body);
  const page = body.querySelector('section');
  if (page && el.clientWidth) body.style.zoom = Math.min(1, el.clientWidth / (page.offsetWidth + 32));
}
