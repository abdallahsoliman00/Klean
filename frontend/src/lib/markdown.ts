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
    code({ text, lang }) {
      const l = lang || '';
      return `<div class="code"><div class="code-head"><span>${l || 'code'}</span><button type="button" data-copy-code>Copy</button></div><pre><code>${highlightBlock(text, l)}</code></pre></div>`;
    },
    // a link to a file the model made opens it in the artifact panel (hooks/useDocumentListeners); other links as usual
    link({ href, tokens }) {
      const path = outputPath(href);
      if (path === null) return false;
      return `<button type="button" class="file-link" data-output-file="${escapeAttr(path)}">${this.parser.parseInline(tokens)}</button>`;
    },
  },
}).use(mathExtension);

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

export const renderMarkdown = (text: string) =>
  DOMPurify.sanitize(marked.parse(text, { async: false }), {
    ADD_ATTR: ['data-copy-code'],
    // KaTeX wraps its MathML in these two, which DOMPurify drops by default (leaving the TeX source as text)
    ADD_TAGS: ['semantics', 'annotation'],
  });
