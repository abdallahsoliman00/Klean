/* Markdown → sanitised HTML. Code blocks get a header with the language and a Copy button
   (handled by hooks/useCodeCopyButtons). */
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

function codeBlock(text: string, lang = '') {
  return `<div class="code"><div class="code-head"><span>${lang || 'code'}</span><button type="button" data-copy-code>Copy</button></div><pre><code>${highlightBlock(text, lang)}</code></pre></div>`;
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
   and lines starting "* " or "- " as bullets. Everything else (headings, links, quotes, numbered lists, an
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
    list: (src) => (/^ {0,3}[*-][ \t]/.test(src) ? false : undefined), // false: the usual list tokenizer, for these bullets only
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
