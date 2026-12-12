/* While a reply streams, each word that has just arrived is wrapped in <span class="w">, which fades in from a slight
   blur (lines, in code). The markdown is drawn again with every chunk, so each word keeps the time it arrived, and a
   redraw picks its fade up where it was. Only the page is touched: the message's text stays as it is, and the
   finished reply is drawn without any of this. */
import { STREAM_WORD_MS } from '../config';

/** How much text a streaming reply has shown, and when each stretch of it arrived (oldest first). */
export interface Arrivals {
  length: number;
  marks: { at: number; time: number }[];
}

export const noArrivals = (): Arrivals => ({ length: 0, marks: [] });

/** Notes the text that is new since the last call, then wraps every word still fading in. */
export function wrapNewWords(root: HTMLElement, seen: Arrivals, now = performance.now()) {
  const total = root.textContent?.length ?? 0;
  if (total > seen.length) {
    seen.marks.push({ at: seen.length, time: now });
    seen.length = total;
  }
  // every word of a stretch arrived at once, so a stretch is done when its fade is (and the oldest finish first)
  seen.marks = seen.marks.filter((m) => now - m.time < STREAM_WORD_MS);
  if (!seen.marks.length) return;
  const from = seen.marks[0].at;
  const arrived = (offset: number) => seen.marks.findLast((m) => m.at <= offset)!.time;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  let offset = 0;
  for (const node of nodes) {
    const text = node.data;
    const start = offset;
    offset += text.length;
    if (offset <= from) continue;
    // code arrives line by line, prose word by word
    const pieces = text.split(node.parentElement?.closest('pre') ? /(\n)/ : /(\s+)/);
    const out = document.createDocumentFragment();
    let at = start;
    for (const piece of pieces) {
      if (piece && at >= from && piece.trim()) {
        const w = document.createElement('span');
        w.className = 'w';
        w.textContent = piece;
        w.style.animationDelay = `${-(now - arrived(at))}ms`;
        out.append(w);
      } else if (piece) out.append(piece);
      at += piece.length;
    }
    node.replaceWith(out);
  }
}
