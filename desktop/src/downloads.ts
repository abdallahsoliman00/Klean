// Downloads: each is saved to the Downloads folder under the name the page
// gave it, its progress fills the taskbar or dock icon, and the page that
// started it hears how it ended (frontend/src/api/desktop.ts), to say so and
// offer to show the file.

import { basename, join } from 'node:path';
import { app, BrowserWindow, type DownloadItem, session, shell, type WebContents } from 'electron';
import * as config from './config';

/** What the page is told when a download ends: id is what it passes to show_download. */
export interface DownloadEnd {
  id: number;
  name: string;
  saved: boolean;
}

/** The downloads under way, for the progress on the icon. */
const active = new Set<DownloadItem>();
/** Where each saved download is, by its id. The page only ever names an id, never a path. */
const savedPaths = new Map<number, string>();
let nextId = 1;

export function trackDownloads(): void {
  session.defaultSession.on('will-download', (_, item, contents) => {
    item.setSavePath(join(app.getPath('downloads'), item.getFilename()));
    active.add(item);
    showProgress();
    item.on('updated', showProgress);
    item.once('done', (_, state) => {
      active.delete(item);
      showProgress();
      // nothing in Klean cancels a download, so a cancelled one needs no word
      if (state !== 'cancelled') finished(item, state === 'completed', contents);
    });
  });
}

/** Opens the folder a saved download is in, with the file selected. */
export function showDownload(id: unknown): void {
  const path = savedPaths.get(Number(id));
  if (!path) throw new Error('That download is no longer known.');
  shell.showItemInFolder(path);
}

function finished(item: DownloadItem, saved: boolean, contents: WebContents): void {
  const path = item.getSavePath();
  const id = nextId++;
  if (saved) {
    savedPaths.set(id, path);
    // macOS bounces the Downloads stack in the dock
    if (process.platform === 'darwin') app.dock?.downloadFinished(path);
  }
  const end: DownloadEnd = { id, name: basename(path), saved };
  if (!contents.isDestroyed()) contents.send(config.DOWNLOAD_CHANNEL, end);
}

/** The share of all downloads under way received so far, on every window's taskbar or dock icon. */
function showProgress(): void {
  const items = [...active];
  const total = items.reduce((sum, item) => sum + item.getTotalBytes(), 0);
  const received = items.reduce((sum, item) => sum + item.getReceivedBytes(), 0);
  // a download of unknown size makes the whole share unknown
  const unknown = items.some((item) => item.getTotalBytes() === 0);
  const progress = items.length === 0 ? config.PROGRESS_NONE : unknown ? config.PROGRESS_UNKNOWN : received / total;
  for (const window of BrowserWindow.getAllWindows()) window.setProgressBar(progress);
}
