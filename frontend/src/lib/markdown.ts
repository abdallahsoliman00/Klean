/* Markdown → sanitised HTML. Code blocks get a header with the language and a copy button
   (handled by hooks/useDocumentListeners). */
import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { highlightBlock } from './highlight';
import { mathExtension } from './math';

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    code: ({ text, lang }) => codeBlock(text, lang),
    // a link to a file the model made opens it in the artifact panel (hooks/useDocumentListeners); other links as usual
    link({ href, tokens }) {
      const path = outputPath(href);
      if (path === null) return false;
      return `<button type="button" class="file-link" data-output-file="${escapeAttr(path)}">${this.parser.parseInline(tokens)}</button>`;
    },
  },
}).use(mathExtension);

// CopyIcon and CheckIcon (components/common/icons.tsx) as HTML; the check shows for a moment after a copy
const COPY_ICONS =
  '<svg class="i-copy" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="5" width="8.5" height="8.5" rx="2"/><path d="M10.5 5V3.8A1.3 1.3 0 009.2 2.5H3.8a1.3 1.3 0 00-1.3 1.3v5.4a1.3 1.3 0 001.3 1.3H5"/></svg>' +
  '<svg class="i-check" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"/></svg>';

function codeBlock(text: string, lang = '') {
  return `<div class="code"><div class="code-head"><span>${lang || 'code'}</span><button type="button" data-copy-code aria-label="Copy code" title="Copy">${COPY_ICONS}</button></div><pre><code>${highlightBlock(text, lang)}</code></pre></div>`;
}

/* Models link the files they made by their path in the sandbox: sandbox:/workspace/outputs/cv.docx,
   /workspace/outputs/cv.docx, outputs/cv.docx… That path under the outputs folder is the file artifact's name. */
const OUTPUT_LINK = /^(?:sandbox:|file:\/\/)?(?:\/workspace\/|\.\/)?outputs\/(.+)$/;

function outputPath(href: string): string | null {
  const m = OUTPUT_LINK.exec(href);
  if (!m) return null;
  try {
    return decodeURI(m[1]);
  } catch {
    return m[1];
  }
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/* The user's own messages get a little markdown only: fenced code, `inline code`, *italics* and _italics_, **bold**,
   and lines starting "* " or "- " as bullets or "1. " as numbered items. Everything else (headings, links, quotes, an
   indented line, a backslash) stays the text they typed. Each line break they typed stays one too. */
const none = () => undefined;
const messageMarked = new Marked({
  gfm: true,
  breaks: true,
  renderer: { code: ({ text, lang }) => codeBlock(text, lang) },
  tokenizer: {
    code: none, // an indented line is not code
    heading: none,
    lheading: none,
    hr: none,
    blockquote: none,
    html: none,
    def: none,
    table: none,
    list: (src) => (/^ {0,3}(?:[*-]|\d{1,9}\.)[ \t]/.test(src) ? false : undefined), // false: the usual list tokenizer, for these lists only
    escape: none,
    tag: none,
    link: none,
    reflink: none,
    autolink: none,
    url: none,
    del: none,
  },
});

const sanitize = (html: string) =>
  DOMPurify.sanitize(html, {
    ADD_ATTR: ['data-copy-code'],
    // KaTeX wraps its MathML in these two, which DOMPurify drops by default (leaving the TeX source as text)
    ADD_TAGS: ['semantics', 'annotation'],
  });

export const renderMarkdown = (text: string) => sanitize(marked.parse(text, { async: false }));

export const renderMessageMarkdown = (text: string) => sanitize(messageMarked.parse(text, { async: false }));
