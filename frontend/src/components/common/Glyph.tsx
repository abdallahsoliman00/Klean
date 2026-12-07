import { fileType } from '../../lib/fileTypes';
import type { FileInfo } from '../../types';
import { FileIcon, KindIcon, SpinnerIcon } from './icons';

/** The coloured square that stands for an artifact kind, or for a file artifact its file type (or a spinner while it is being written). */
export function Glyph({ kind, file, busy }: { kind?: string; file?: FileInfo | null; busy?: boolean }) {
  const icon = busy ? <SpinnerIcon /> : file ? <FileIcon type={fileType(file.name, file.mediaType)} size={18} /> : <KindIcon kind={kind} />;
  return <span className={'glyph' + (file ? ' file' : '')}>{icon}</span>;
}
