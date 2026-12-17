/* The composer's text marked up as it is typed: `inline code`, **bold**, *italics* and _italics_, and lines starting
   "* " or "- " as bullets, the same markdown a sent message shows (lib/markdown.ts). The marks themselves stay in
   the text, faint, so the HTML's text is always exactly the text typed: offsets into one are offsets into the other. */

const escapeHtml = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

const BULLET = /^( {0,3})([*-]) /;
const CODE = /`[^`]+`/g;
const STRONG = /\*\*([^\s*](?:.*?[^\s*])?)\*\*/g;
const EM_STAR = /(?<!\*)\*([^\s*](?:.*?[^\s*])?)\*(?!\*)/g;
const EM_UNDERSCORE = /(?<![\w_])_([^\s_](?:.*?[^\s_])?)_(?![\w_])/g;

const STRONG_BIT = 1;
const EM_BIT = 2;
const MARK_BIT = 4;
const CLASSES: [number, string][] = [
  [STRONG_BIT, 'md-strong'],
  [EM_BIT, 'md-em'],
  [MARK_BIT, 'md-mark'],
];

/** HTML for the composer's text, its markdown marked. */
export const markText = (value: string) => value.split('\n').map(markLine).join('\n');

function markLine(line: string): string {
  const bullet = BULLET.exec(line);
  if (!bullet) return markInline(line);
  const indent = bullet[1];
  return escapeHtml(indent) + `<span class="md-bullet">${bullet[2]}</span>` + markInline(line.slice(indent.length + 1));
}

/** A line: its code spans as they are, and bold and italics in the text between them. */
function markInline(line: string): string {
  let html = '';
  let last = 0;
  for (const m of line.matchAll(CODE)) {
    html += markEmphasis(line.slice(last, m.index));
    html += `<code class="md-code"><span class="md-mark">\`</span>${escapeHtml(m[0].slice(1, -1))}<span class="md-mark">\`</span></code>`;
    last = m.index + m[0].length;
  }
  return html + markEmphasis(line.slice(last));
}

/** Bold and italics. Each character gets its styles, and runs of the same styles become one span, so overlapping
    marks (**a *b** c*) still make well-formed HTML. */
function markEmphasis(text: string): string {
  const styles = Array.from({ length: text.length }, () => 0);
  let rest = text;
  const mark = (re: RegExp, bit: number, width: number) => {
    for (const m of rest.matchAll(re)) {
      const end = m.index + m[0].length;
      for (let i = m.index; i < end; i++) styles[i] |= bit;
      for (let i = 0; i < width; i++) styles[m.index + i] |= MARK_BIT;
      for (let i = 0; i < width; i++) styles[end - 1 - i] |= MARK_BIT;
    }
  };
  mark(STRONG, STRONG_BIT, 2);
  // the stars of bold are not italics' stars
  rest = text.replace(/./g, (c, i: number) => (styles[i] & MARK_BIT ? '\0' : c));
  mark(EM_STAR, EM_BIT, 1);
  mark(EM_UNDERSCORE, EM_BIT, 1);

  let html = '';
  for (let start = 0; start < text.length; ) {
    let end = start + 1;
    while (end < text.length && styles[end] === styles[start]) end++;
    const run = escapeHtml(text.slice(start, end));
    const cls = CLASSES.filter(([bit]) => styles[start] & bit).map(([, c]) => c);
    html += cls.length ? `<span class="${cls.join(' ')}">${run}</span>` : run;
    start = end;
  }
  return html;
}
