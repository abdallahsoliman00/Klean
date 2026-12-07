import { fileType, fileTypeLabel, formatBytes } from '../../lib/fileTypes';
import type { FileInput } from '../../types';
import { CloseIcon, FileIcon, PageIcon, SpinnerIcon } from '../common/icons';

/** A document as a chip: uploading (in the composer), or uploaded, when `href` downloads it. */
export interface DocChip {
  key: string | number;
  name: string;
  size: number;
  mediaType?: string;
  uploading?: boolean;
  href?: string;
}

/** Text files and documents as a row of name chips; in the composer each can also be removed. */
export function FileChips({ files = [], docs = [], onRemoveFile, onRemoveDoc }: {
  files?: FileInput[];
  docs?: DocChip[];
  onRemoveFile?: (i: number) => void;
  onRemoveDoc?: (i: number) => void;
}) {
  return (
    <ul className="file-chips">
      {files.map((f, i) => (
        <li key={'f' + i} className="file-chip" title={`${f.name} · ${f.text.split('\n').length} lines`}>
          <PageIcon />
          <span className="file-name">{f.name}</span>
          {onRemoveFile && <RemoveButton name={f.name} onClick={() => onRemoveFile(i)} />}
        </li>
      ))}
      {docs.map((d, i) => (
        <li key={d.key} className="file-chip doc">
          <DocBody doc={d} />
          {onRemoveDoc && <RemoveButton name={d.name} onClick={() => onRemoveDoc(i)} />}
        </li>
      ))}
    </ul>
  );
}

/** The icon (a spinner while uploading), name and size; a link when the document can be downloaded. */
function DocBody({ doc: d }: { doc: DocChip }) {
  const about = `${d.name} · ${fileTypeLabel(d.name, d.mediaType)}, ${formatBytes(d.size)}`;
  const body = (
    <>
      {d.uploading ? <SpinnerIcon /> : <FileIcon type={fileType(d.name, d.mediaType)} />}
      <span className="file-name">{d.name}</span>
      {!d.uploading && <span className="file-size">{formatBytes(d.size)}</span>}
    </>
  );
  if (!d.href)
    return (
      <span className="doc-body" title={about + (d.uploading ? ' · uploading' : '')}>
        {body}
      </span>
    );
  return (
    <a className="doc-body" href={d.href} download={d.name} title={about + ' · click to download'}>
      {body}
    </a>
  );
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" className="file-x" aria-label={`Remove ${name}`} title="Remove" onClick={onClick}>
      <CloseIcon />
    </button>
  );
}
