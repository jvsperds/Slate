/* ---------- Markdown, for text that arrives through the API, an import or a comment ---------- */
import { Marked } from 'marked';
import { esc, plainText, safeHtml } from './utils.js';

const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: ({ text }) => esc(text), // tags people type are text, not markup
    image: ({ href, text }) => `<a href="${esc(href)}">${esc(text || href)}</a>`, // outside pictures are blocked, so link to them
    checkbox: ({ checked }) => (checked ? '☑ ' : '☐ '),
    heading({ tokens }) {
      return `<h4>${this.parser.parseInline(tokens)}</h4>`;
    },
  },
});
export const mdHtml = text => safeHtml(marked.parse(text));

/* Descriptions are HTML. Until someone formats one in the editor it holds only lines of text, which may be Markdown. */
export const descHtml = html => (/<(?!\/?(p|br|div)\b)/i.test(html || '') ? safeHtml(html) : mdHtml(plainText(html)));
