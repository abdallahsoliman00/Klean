/* What changed between two texts, line by line, for showing a skill change. */
import { DIFF_MAX_CELLS } from '../config.ts';

export interface DiffLine {
  kind: 'same' | 'add' | 'del';
  text: string;
}
/** A line of the diff, or a stretch of unchanged lines folded into one. */
export type DiffItem = DiffLine | { kind: 'skip'; count: number };

const line = (kind: DiffLine['kind']) => (text: string): DiffLine => ({ kind, text });

/** The lines of `after` against those of `before`: kept, added and removed, in order. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  return [...a.slice(0, start).map(line('same')), ...changed(a.slice(start, endA), b.slice(start, endB)), ...a.slice(endA).map(line('same'))];
}

/** The stretch between the common start and end, by longest common subsequence. */
function changed(a: string[], b: string[]): DiffLine[] {
  if (a.length * b.length > DIFF_MAX_CELLS) return [...a.map(line('del')), ...b.map(line('add'))];
  // common[i][j]: how many lines a[i..] and b[j..] have in common
  const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(line('same')(a[i]));
      i++;
      j++;
    } else if (common[i + 1][j] >= common[i][j + 1]) out.push(line('del')(a[i++]));
    else out.push(line('add')(b[j++]));
  }
  return [...out, ...a.slice(i).map(line('del')), ...b.slice(j).map(line('add'))];
}

/** The diff with only `context` unchanged lines kept on each side of a change; longer unchanged stretches fold. */
export function foldUnchanged(lines: DiffLine[], context: number): DiffItem[] {
  const near = lines.map(() => false);
  lines.forEach((l, i) => {
    if (l.kind === 'same') return;
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) near[k] = true;
  });
  const out: DiffItem[] = [];
  for (let i = 0; i < lines.length; ) {
    let j = i;
    while (j < lines.length && !near[j]) j++;
    if (j > i) out.push({ kind: 'skip', count: j - i });
    else out.push(lines[j++]);
    i = j;
  }
  return out;
}
