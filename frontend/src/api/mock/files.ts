/* The mock's sandbox files: documents uploaded for it, and the bytes behind file artifacts, at each version. */
import { MAX_DOCUMENT_BYTES, MOCK_LATENCY, STATUS_INVALID, STATUS_NOT_FOUND, STATUS_TOO_LARGE } from '../../config';
import type { SheetPreview, Upload } from '../../types';
import { ApiError } from '../errors';
import { uid } from './data';
import { sleep } from './helpers';

const uploads = new Map<string, { upload: Upload; file: File }>();
/** File artifacts' bytes and previews, by `id@version`. */
const blobs = new Map<string, { file: Blob; preview: Blob | null }>();
const urls = new Map<Blob, string>();

/** One object URL per blob, kept for the page's life like the mock's other data. */
const urlOf = (b: Blob) => urls.get(b) ?? (urls.set(b, URL.createObjectURL(b)), urls.get(b)!);

export async function createUpload(file: File, signal?: AbortSignal): Promise<Upload> {
  await sleep(MOCK_LATENCY.toolRun);
  signal?.throwIfAborted();
  if (file.size > MAX_DOCUMENT_BYTES) throw new ApiError(`${file.name} is larger than ${MAX_DOCUMENT_BYTES >> 20} MB.`, STATUS_TOO_LARGE);
  const upload: Upload = { id: 'up_' + uid(), name: file.name, mediaType: file.type || 'application/octet-stream', size: file.size };
  uploads.set(upload.id, { upload, file });
  return { ...upload };
}

export const uploadUrl = (id: string) => (uploads.has(id) ? urlOf(uploads.get(id)!.file) : '#');

/** The uploads with these ids, as a message carries them. */
export function messageUploads(ids: string[] = []): Upload[] {
  return ids.map((id) => {
    const u = uploads.get(id);
    if (!u) throw new ApiError('An attached document is no longer available. Attach it again.', STATUS_INVALID);
    return { ...u.upload };
  });
}

export function saveFile(id: string, version: number, file: Blob, preview: Blob | null) {
  blobs.set(`${id}@${version}`, { file, preview });
}

export const fileUrl = (id: string, version: number) => {
  const b = blobs.get(`${id}@${version}`);
  return b ? urlOf(b.file) : '#';
};

export async function filePreview(id: string, version: number): Promise<Blob> {
  await sleep(MOCK_LATENCY.read);
  const b = blobs.get(`${id}@${version}`);
  if (!b?.preview) throw new ApiError('This file has no preview.', STATUS_NOT_FOUND);
  return b.preview;
}

/** A small workbook for /sheet: its CSV and its preview, with a revision stamp so each version differs. */
export function sampleSheet(revision: number): { csv: Blob; preview: Blob } {
  const rows = [
    ['Month', 'Region', 'Orders', 'Revenue', 'Growth'],
    ['January', 'North', '1,204', '$48,160', '4.2%'],
    ['February', 'North', '1,318', '$52,720', '9.5%'],
    ['March', 'South', '987', '$39,480', '-2.1%'],
    ['April', 'South', '1,402', '$56,080', '12.0%'],
    ['Total', '', '4,911', '$196,440', ''],
  ];
  if (revision > 1) rows.push([`Revised (v${revision})`, '', '', '', '']);
  const notes = [['Source', 'Orders export, cleaned in the sandbox'], ['Rows', String(rows.length - 2)]];
  const preview: SheetPreview = { sheets: [{ name: 'Summary', rows, truncated: false }, { name: 'Notes', rows: notes, truncated: false }] };
  const csv = rows.map((r) => r.map((c) => (/[",]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',')).join('\n') + '\n';
  return { csv: new Blob([csv], { type: 'text/csv' }), preview: new Blob([JSON.stringify(preview)], { type: 'application/json' }) };
}
