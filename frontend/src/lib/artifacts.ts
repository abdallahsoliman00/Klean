/* Labels, file names and highlighting languages for artifacts. */
import {
  ARTIFACT_CREATE_TOOLS, ARTIFACT_KIND_EXTENSION, ARTIFACT_KIND_LABELS, ARTIFACT_KIND_LANGUAGE, ARTIFACT_TOOLS, FALLBACK_EXTENSION, FILE_KIND,
  LANGUAGE_EXTENSION, MAX_FILENAME_CHARS, REPORT_KIND,
} from '../config';
import type { FileInfo, Message } from '../types';
import { fileTypeLabel } from './fileTypes';
import { languageName } from './highlight';

/** "Python", "HTML page", "Document"… and for a file its type: "Excel workbook", "PDF"… */
export function kindLabel(a: { kind?: string; language?: string; file?: FileInfo | null }): string {
  if (a.kind === 'code') return languageName(a.language) || 'Code';
  if (a.file) return fileTypeLabel(a.file.name, a.file.mediaType);
  return ARTIFACT_KIND_LABELS[a.kind ?? ''] || a.kind || 'Artifact';
}

/** A report is shown as pages and downloaded as a PDF; the HTML it is made of is never shown. */
export const isReport = (a?: { kind?: string }) => a?.kind === REPORT_KIND;

/** A file made in the sandbox: previewed or downloaded, never shown as text. */
export const isFile = (a?: { kind?: string }) => a?.kind === FILE_KIND;

/** highlight.js language for the Code tab ('' when unknown). */
export const codeLanguage = (a: { kind: string; language: string }) =>
  ARTIFACT_KIND_LANGUAGE[a.kind] || String(a.language || '').toLowerCase();

/** A safe download name from the title, with an extension that fits the content. */
export function artifactFilename(a: { kind: string; language: string; title: string }): string {
  const ext = ARTIFACT_KIND_EXTENSION[a.kind] || LANGUAGE_EXTENSION[String(a.language || '').toLowerCase()] || FALLBACK_EXTENSION;
  const base =
    String(a.title || '')
      // oxlint-disable-next-line no-control-regex -- control characters are exactly what must go
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s.]+|[\s.]+$/g, '')
      .slice(0, MAX_FILENAME_CHARS) || 'artifact';
  return base.toLowerCase().endsWith('.' + ext) ? base : `${base}.${ext}`;
}

/** Ids of the artifacts these messages created (they go away when the messages are edited out or regenerated):
    by the create tools, and by commands whose files became new artifacts. */
export function artifactsCreatedBy(msgs: Message[]): Set<string> {
  const ids = new Set<string>();
  for (const p of toolPartsOf(msgs)) {
    if (ARTIFACT_CREATE_TOOLS.includes(p.name) && p.result?.artifactId) ids.add(p.result.artifactId);
    for (const a of p.result?.artifacts ?? []) if (a.version === 1) ids.add(a.artifactId);
  }
  return ids;
}

/** Whether these messages made or changed artifacts. Editing them out also takes back the versions they added. */
export const artifactsTouchedBy = (msgs: Message[]) => toolPartsOf(msgs).some((p) => ARTIFACT_TOOLS.includes(p.name) && p.status === 'done');

const toolPartsOf = (msgs: Message[]) => msgs.flatMap((m) => m.parts ?? []).filter((p) => p.type === 'tool');
