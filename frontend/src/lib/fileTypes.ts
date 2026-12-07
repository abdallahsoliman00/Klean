/* What kind of document a file is, by its extension (or media type), and how big, for chips, the panel and the library. */
import { FILE_TYPES, type FileType } from '../config';

const extension = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** Media types that say the type when the extension doesn't. */
const MEDIA_HINTS: [RegExp, FileType][] = [
  [/wordprocessing|msword|opendocument\.text|rtf/, 'word'],
  [/spreadsheet|ms-excel/, 'excel'],
  [/presentation|powerpoint/, 'powerpoint'],
  [/pdf/, 'pdf'],
  [/csv|tab-separated/, 'csv'],
  [/^image\//, 'image'],
];

/** "word", "excel", "pdf"… or "other". */
export function fileType(name: string, mediaType = ''): FileType {
  const ext = extension(name);
  for (const [type, { extensions }] of Object.entries(FILE_TYPES)) if ((extensions as readonly string[]).includes(ext)) return type as FileType;
  return MEDIA_HINTS.find(([re]) => re.test(mediaType))?.[1] ?? 'other';
}

/** "Word document", "Excel workbook"… "File". */
export const fileTypeLabel = (name: string, mediaType?: string) => FILE_TYPES[fileType(name, mediaType)].label;

/** The file's extension, lower case without the dot ("" for none). */
export const fileExtension = extension;

/** "812 B", "48 KB", "3.4 MB": one decimal under 10. */
export function formatBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  const shown = i === 0 ? String(n) : n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n));
  return `${shown} ${units[i]}`;
}
