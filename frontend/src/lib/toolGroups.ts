/* Sandbox calls that follow one another (commands run, files looked at) fold into one row that sums them up, so a
   long stretch of work doesn't push the reply's prose out of view. */
import type { Part, SavedArtifact, ToolPart, ToolResult } from '../types';

/** The tools whose calls fold together. */
const GROUPED = new Set(['run_command', 'view_file']);

/** One thing to draw in a message: a part as it is, or a run of two or more sandbox calls. `index` is where it
    starts in the message's parts. */
export type PartItem = { kind: 'part'; part: Part; index: number } | { kind: 'group'; parts: ToolPart[]; index: number };

const grouped = (p: Part): p is ToolPart => p.type === 'tool' && GROUPED.has(p.name);
/* Blank prose, such as a newline between two calls, isn't drawn, so it doesn't split a run. */
const blank = (p: Part) => p.type === 'text' && !p.text.trim();

/** The parts with each run of two or more sandbox calls, with nothing but blank prose between them, as one group. */
export function groupParts(parts: Part[]): PartItem[] {
  const items: PartItem[] = [];
  let i = 0;
  while (i < parts.length) {
    const run: ToolPart[] = [];
    let end = i;
    for (let j = i; j < parts.length && (grouped(parts[j]) || (run.length > 0 && blank(parts[j]))); j++) {
      if (grouped(parts[j])) {
        run.push(parts[j] as ToolPart);
        end = j;
      }
    }
    if (run.length > 1) {
      items.push({ kind: 'group', parts: run, index: i });
      i = end + 1;
    } else {
      items.push({ kind: 'part', part: parts[i], index: i });
      i++;
    }
  }
  return items;
}

/** "Exit code 2", "Timed out", "Stopped (signal 9)", or "" when the command succeeded or hasn't ended. */
export function commandFailure(r: ToolResult | null | undefined): string {
  if (!r) return '';
  if (r.timedOut) return 'Timed out';
  if (r.exitCode != null && r.exitCode !== 0) return `Exit code ${r.exitCode}`;
  if (r.exitCode == null && r.signal != null) return `Stopped (signal ${r.signal})`;
  return '';
}

/** Whether a call went wrong: it couldn't run, or its command failed. */
export const callFailed = (p: ToolPart) => p.status === 'error' || (p.name === 'run_command' && !!p.status && !!commandFailure(p.result));

const counted = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** What the group's finished calls did, like "Ran 4 commands, looked at 2 files". Empty while none has finished. */
export function groupLabel(parts: ToolPart[]): string {
  const done = parts.filter((p) => p.status);
  const commands = done.filter((p) => p.name === 'run_command').length;
  const looks = done.length - commands;
  const said = [commands && `ran ${counted(commands, 'a command', 'commands')}`, looks && `looked at ${counted(looks, 'a file', 'files')}`]
    .filter(Boolean)
    .join(', ');
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** What a call still running is doing, as its own row says it. */
export function runningLabel(p: ToolPart): string {
  if (p.name === 'view_file') {
    const path = p.result?.path || p.args?.path;
    return path ? `Looking at ${path}…` : 'Looking at a file…';
  }
  return p.args?.command ? 'Running a command…' : 'Writing a command…';
}

/** Each file once, at the newest version the calls made of it, in the order the files were first made. */
export function newestVersions(made: SavedArtifact[]): SavedArtifact[] {
  const newest = new Map<string, SavedArtifact>();
  for (const a of made) if ((newest.get(a.artifactId)?.version ?? 0) < a.version) newest.set(a.artifactId, a);
  return [...newest.values()];
}
