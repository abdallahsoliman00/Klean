/* The composer's text marked up as it is typed: `inline code`, **bold**, *italics* and _italics_, and lines starting
   "* " or "- " as bullets and "1. " as numbered items, the same markdown a sent message shows (lib/markdown.ts). The marks stay in the text, so
   the HTML's text is always exactly the text typed: offsets into one are offsets into the other. Each mark carries
   the span it belongs to (data-from, data-to: offsets into the text), so the field can show a span's marks only while
   the caret is at it (components/Composer/EditableField.tsx). */

const escapeHtml = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

// a list item's marker: its indent, then a bullet (* or -) or a number ("1.")
const LIST = /^( {0,3})(?:([*-])|(\d{1,9})\.) /;
const CODE = /`[^`]+`/g;
const STRONG = /\*\*([^\s*](?:.*?[^\s*])?)\*\*/g;
const EM_STAR = /(?<!\*)\*([^\s*](?:.*?[^\s*])?)\*(?!\*)/g;
const EM_UNDERSCORE = /(?<![\w_])_([^\s_](?:.*?[^\s_])?)_(?![\w_])/g;

const STRONG_BIT = 1;
const EM_BIT = 2;
const CLASSES: [number, string][] = [
  [STRONG_BIT, 'md-strong'],
  [EM_BIT, 'md-em'],
];

/** A mark (`, **, *, _) of the span from..to. */
const markSpan = (text: string, from: number, to: number, cls = '') =>
  `<span class="${(cls + ' md-mark').trim()}" data-from="${from}" data-to="${to}">${escapeHtml(text)}</span>`;

/** HTML for the composer's text, its markdown marked. */
export function markText(value: string): string {
  let at = 0;
  return value
    .split('\n')
    .map((line) => {
      const html = markLine(line, at);
      at += line.length + 1;
      return html;
    })
    .join('\n');
}

/** A line, `at` its offset into the text. */
function markLine(line: string, at: number): string {
  const item = LIST.exec(line);
  if (!item) return markInline(line, at);
  const [marker, indent, bullet, number] = item;
  const rest = marker.length - 1; // the space after the marker stays plain text
  const sign = bullet ? `<span class="md-bullet${bullet === '*' ? ' star' : ''}">${bullet}</span>` : `<span class="md-number">${number}.</span>`;
  return `<span class="md-item"${hangStyle(indent, number)}>${indent}${sign}${markInline(line.slice(rest), at + rest)}</span>`;
}

/** What makes an item's marker wider than usual, for the indent of its wrapped lines (.md-item in Composer.css). */
function hangStyle(indent: string, number = ''): string {
  const vars = [indent && `--md-spaces:${indent.length}`, number.length > 1 && `--md-digits:${number.length}`].filter(Boolean);
  return vars.length ? ` style="${vars.join(';')}"` : '';
}

/** A line: its code spans as they are, and bold and italics in the text between them. */
function markInline(line: string, at: number): string {
  let html = '';
  let last = 0;
  for (const m of line.matchAll(CODE)) {
    const [from, to] = [at + m.index, at + m.index + m[0].length];
    html += markEmphasis(line.slice(last, m.index), at + last);
    html += `<code class="md-code">${markSpan('`', from, to)}${escapeHtml(m[0].slice(1, -1))}${markSpan('`', from, to)}</code>`;
    last = m.index + m[0].length;
  }
  return html + markEmphasis(line.slice(last), at + last);
}

/** Bold and italics. Each character gets its styles (and, for a mark, its span), and runs of the same become one
    element, so overlapping marks (**a *b** c*) still make well-formed HTML. */
function markEmphasis(text: string, at: number): string {
  const styles = Array.from({ length: text.length }, () => 0);
  const spans: ([number, number] | null)[] = Array.from({ length: text.length }, () => null);
  let rest = text;
  const mark = (re: RegExp, bit: number, width: number) => {
    for (const m of rest.matchAll(re)) {
      const end = m.index + m[0].length;
      const span: [number, number] = [at + m.index, at + end];
      for (let i = m.index; i < end; i++) styles[i] |= bit;
      for (let i = 0; i < width; i++) spans[m.index + i] = spans[end - 1 - i] = span;
    }
  };
  mark(STRONG, STRONG_BIT, 2);
  // the stars of bold are not italics' stars
  rest = text.replace(/./g, (c, i: number) => (spans[i] ? '\0' : c));
  mark(EM_STAR, EM_BIT, 1);
  mark(EM_UNDERSCORE, EM_BIT, 1);

  let html = '';
  for (let start = 0; start < text.length; ) {
    let end = start + 1;
    while (end < text.length && styles[end] === styles[start] && spans[end] === spans[start]) end++;
    const run = text.slice(start, end);
    const cls = CLASSES.filter(([bit]) => styles[start] & bit)
      .map(([, c]) => c)
      .join(' ');
    const span = spans[start];
    if (span) html += markSpan(run, span[0], span[1], cls);
    else html += cls ? `<span class="${cls}">${escapeHtml(run)}</span>` : escapeHtml(run);
    start = end;
  }
  return html;
}

const lineStart = (value: string, at: number) => value.lastIndexOf('\n', at - 1) + 1;

/** The marker that starts the next item after `item` (a LIST match): the same bullet, or the next number. */
const nextMarker = ([marker, indent, bullet, n]: RegExpExecArray) => (bullet ? marker : `${indent}${Number(n) + 1}. `);

/** A new line was typed just before `caret`: after a list item the new line is the next item (the same bullet, or
    the next number), and on an empty item its marker goes instead, ending the list. The new value and caret, or null
    when the line was no list item. */
export function continueList(value: string, caret: number): [string, number] | null {
  const start = lineStart(value, caret - 1);
  const line = value.slice(start, caret - 1);
  const item = LIST.exec(line);
  if (!item) return null;
  if (line === item[0]) return [value.slice(0, start) + value.slice(caret), start];
  const next = nextMarker(item);
  return [value.slice(0, caret) + next + value.slice(caret), caret + next.length];
}

/** Where the list marker ending at `caret` starts (so one Backspace takes it away), or null when none ends there. */
export function markerBefore(value: string, caret: number): number | null {
  const start = lineStart(value, caret);
  return LIST.exec(value.slice(start, caret))?.[0].length === caret - start ? start : null;
}
