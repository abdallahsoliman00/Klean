/* Calls of one family that follow one another (sandbox work: commands run, files looked at; web research: searches
   run, pages read) fold into one row that sums them up, so a long stretch of work doesn't push the reply's prose out
   of view. */
import type { Part, SavedArtifact, ToolPart, ToolResult } from '../types';
import { domainOf } from './urls.ts';

/** The tools whose calls fold together, by family. Only calls of the same family share a group. */
const FAMILY: Record<string, 'sandbox' | 'web'> = { run_command: 'sandbox', view_file: 'sandbox', web_search: 'web', fetch_page: 'web' };

/** One thing to draw in a message: a part as it is, or a run of two or more calls of one family. `index` is where it
    starts in the message's parts. */
export type PartItem = { kind: 'part'; part: Part; index: number } | { kind: 'group'; parts: ToolPart[]; index: number };

const familyOf = (p: Part) => (p.type === 'tool' ? FAMILY[p.name] : undefined);
/** Whether the group is web research rather than sandbox work. */
export const isWebGroup = (parts: ToolPart[]) => familyOf(parts[0]) === 'web';
/* Blank prose, such as a newline between two calls, isn't drawn, so it doesn't split a run. */
const blank = (p: Part) => p.type === 'text' && !p.text.trim();

/** The parts with each run of two or more calls of one family, with nothing but blank prose between them, as one
    group. */
export function groupParts(parts: Part[]): PartItem[] {
  const items: PartItem[] = [];
  let i = 0;
  while (i < parts.length) {
    const family = familyOf(parts[i]);
    const inRun = (p: Part) => !!family && familyOf(p) === family;
    const run: ToolPart[] = [];
    let end = i;
    for (let j = i; j < parts.length && (inRun(parts[j]) || (run.length > 0 && blank(parts[j]))); j++) {
      if (inRun(parts[j])) {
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

/** How each grouped tool's finished calls are said, given how many there are. */
const DONE: Record<string, (n: number) => string> = {
  run_command: (n) => `ran ${counted(n, 'a command', 'commands')}`,
  view_file: (n) => `looked at ${counted(n, 'a file', 'files')}`,
  web_search: (n) => `searched the web${n === 1 ? '' : ` ${n} times`}`,
  fetch_page: (n) => `read ${counted(n, 'a page', 'pages')}`,
};

/** What the group's finished calls did, like "Ran 4 commands, looked at 2 files" or "Searched the web 3 times, read a
    page". Empty while none has finished. */
export function groupLabel(parts: ToolPart[]): string {
  const done = parts.filter((p) => p.status);
  const said = Object.entries(DONE)
    .map(([name, say]) => {
      const n = done.filter((p) => p.name === name).length;
      return n ? say(n) : '';
    })
    .filter(Boolean)
    .join(', ');
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** What a call still running is doing, as its own row says it. */
export function runningLabel(p: ToolPart): string {
  switch (p.name) {
    case 'view_file': {
      const path = p.result?.path || p.args?.path;
      return path ? `Looking at ${path}…` : 'Looking at a file…';
    }
    case 'web_search':
      return p.args?.query ? `Searching for ${p.args.query}…` : 'Searching the web…';
    case 'fetch_page':
      return p.args?.url ? `Reading ${domainOf(p.args.url)}…` : 'Reading a page…';
    default:
      return p.args?.command ? 'Running a command…' : 'Writing a command…';
  }
}

/** Each file once, at the newest version the calls made of it, in the order the files were first made. */
export function newestVersions(made: SavedArtifact[]): SavedArtifact[] {
  const newest = new Map<string, SavedArtifact>();
  for (const a of made) if ((newest.get(a.artifactId)?.version ?? 0) < a.version) newest.set(a.artifactId, a);
  return [...newest.values()];
}
