import type { Message, ToolPart } from '../../types';
import { ARTIFACT_CREATE_TOOLS } from '../../config';
import { artifacts, olderVersions } from './data';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Every tool call in these messages, with the message it belongs to. */
export function* toolParts(messages: Message[]): Generator<{ m: Message; p: ToolPart }> {
  for (const m of messages) for (const p of m.parts || []) if (p.type === 'tool') yield { m, p };
}

function drop(id: string) {
  const i = artifacts.findIndex((a) => a.id === id);
  if (i > -1) artifacts.splice(i, 1);
}

/** Editing or regenerating also removes the artifacts those messages created, and the file versions their commands added. */
export function dropArtifacts(msgs: Message[]) {
  for (const { p } of toolParts(msgs)) {
    if (ARTIFACT_CREATE_TOOLS.includes(p.name) && p.result?.artifactId) drop(p.result.artifactId);
    // newest first, so each version goes back to the one before it
    for (const saved of (p.result?.artifacts ?? []).toReversed()) {
      const a = artifacts.find((x) => x.id === saved.artifactId);
      const prev = olderVersions[saved.artifactId]?.at(-1);
      if (saved.version === 1 || !prev) drop(saved.artifactId);
      else if (a?.version === saved.version) {
        olderVersions[saved.artifactId].pop();
        Object.assign(a, { version: prev.version, title: prev.title, file: prev.file, updatedAt: prev.createdAt });
      }
    }
  }
}
