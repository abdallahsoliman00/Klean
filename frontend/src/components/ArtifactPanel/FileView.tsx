import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import { PDF_TYPE, PDF_VIEWER_HASH } from '../../config';
import { fileType, fileTypeLabel, formatBytes } from '../../lib/fileTypes';
import type { Artifact, FileInfo, SheetPreview } from '../../types';
import { DownloadIcon, FileIcon, SpinnerIcon } from '../common/icons';
import { SheetView } from './SheetView';

const NO_PREVIEW = 'There’s no preview for this file. Download it to open it.';
const DAMAGED = 'The image is damaged or in a format this browser can’t show.';

/** A file made in the sandbox, at the version on show: its PDF pages, its sheets or the image, or a card to download it. */
export function FileView({ artifact: a }: { artifact: Artifact }) {
  const file = a.file;
  if (!file?.preview) return <FileCard artifact={a} note={NO_PREVIEW} />;
  return <Preview artifact={a} file={file} />;
}

/** What was loaded, for the request it answers: one for another version (or an earlier attempt) is still loading. */
type Loaded = { key: string } & ({ blob: Blob } | { error: string });

function Preview({ artifact: a, file }: { artifact: Artifact; file: FileInfo }) {
  const [result, setResult] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${a.id}@${a.version}#${attempt}`;
  useEffect(() => {
    let current = true;
    api.artifacts.preview(a.id, a.version).then(
      (blob) => current && setResult({ key, blob }),
      (e: Error) => current && setResult({ key, error: e.message }),
    );
    return () => {
      current = false;
    };
  }, [key, a.id, a.version]);
  const loaded = result?.key === key ? result : null;

  if (!loaded)
    return (
      <div className="art-loading" role="status">
        <SpinnerIcon size={16} />
        Loading the preview…
      </div>
    );
  if ('error' in loaded) return <FileCard artifact={a} note={`The preview couldn’t be loaded. ${loaded.error}`} onRetry={() => setAttempt((n) => n + 1)} />;
  if (file.preview === 'sheet') return <SheetFromBlob blob={loaded.blob} artifact={a} />;
  if (file.preview === 'pdf') return <PdfFrame blob={loaded.blob} title={a.title} />;
  return <ImageView blob={loaded.blob} artifact={a} />;
}

/** Points the element at an object URL for the blob (plus `suffix`), revoked when it is no longer shown. */
function useBlobSrc<T extends HTMLImageElement | HTMLIFrameElement>(blob: Blob, suffix = '') {
  const el = useRef<T>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (el.current) el.current.src = url + suffix;
    return () => URL.revokeObjectURL(url);
  }, [blob, suffix]);
  return el;
}

// React's types don't know this attribute yet
declare module 'react' {
  interface IframeHTMLAttributes<T> {
    credentialless?: boolean;
  }
}

/** The browser's own PDF viewer. Its frame can't be sandboxed (Chrome's viewer refuses to run there); that is safe
    because it holds nothing but this PDF's blob. It is credentialless: in the cross-origin isolated UI
    (backend isolate()) the viewer shows a blank frame otherwise. */
function PdfFrame({ blob, title }: { blob: Blob; title: string }) {
  const pdf = useMemo(() => new Blob([blob], { type: PDF_TYPE }), [blob]);
  const frame = useBlobSrc<HTMLIFrameElement>(pdf, PDF_VIEWER_HASH);
  // oxlint-disable-next-line react/iframe-missing-sandbox -- see above
  return <iframe className="art-pdf" ref={frame} title={title} credentialless />;
}

function ImageView({ blob, artifact: a }: { blob: Blob; artifact: Artifact }) {
  const img = useBlobSrc<HTMLImageElement>(blob);
  const [broken, setBroken] = useState(false);
  if (broken) return <FileCard artifact={a} note={DAMAGED} />;
  return (
    <div className="art-scroll art-image">
      <img ref={img} alt={a.title} onError={() => setBroken(true)} />
    </div>
  );
}

function SheetFromBlob({ blob, artifact: a }: { blob: Blob; artifact: Artifact }) {
  const [sheet, setSheet] = useState<SheetPreview | { error: string } | null>(null);
  useEffect(() => {
    let current = true;
    blob.text().then(
      (text) => current && setSheet(JSON.parse(text) as SheetPreview),
      (e: Error) => current && setSheet({ error: e.message }),
    );
    return () => {
      current = false;
    };
  }, [blob]);
  if (!sheet) return null;
  if ('error' in sheet) return <FileCard artifact={a} note={`The preview couldn’t be loaded. ${sheet.error}`} />;
  return <SheetView preview={sheet} />;
}

/** The file as a card: what it is, how big, a note, and Download (and Try again, when the preview failed). */
function FileCard({ artifact: a, note, onRetry }: { artifact: Artifact; note: string; onRetry?: () => void }) {
  const file = a.file!;
  return (
    <div className="art-scroll file-card-wrap">
      <div className="file-card">
        <FileIcon type={fileType(file.name, file.mediaType)} size={48} />
        <div className="file-card-name">{baseName(file.name)}</div>
        <div className="file-card-meta">
          {fileTypeLabel(file.name, file.mediaType)} · {formatBytes(file.size)}
        </div>
        <p className="file-card-note">{note}</p>
        <div className="file-card-actions">
          {onRetry && (
            <button type="button" className="btn" onClick={onRetry}>
              Try again
            </button>
          )}
          <DownloadLink artifact={a} className="btn primary" />
        </div>
      </div>
    </div>
  );
}

export const baseName = (name: string) => name.split('/').at(-1) || name;

/** Downloads the file at the version on show. */
export function DownloadLink({ artifact: a, className }: { artifact: Artifact; className: string }) {
  return (
    <a className={className} href={api.artifacts.fileUrl(a.id, a.version)} download={baseName(a.file?.name ?? a.title)}>
      <DownloadIcon />
      Download
    </a>
  );
}
