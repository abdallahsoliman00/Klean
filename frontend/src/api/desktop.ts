/* The desktop app (Electron) runs the backend and updates itself, so updates go to the app, not the backend.
   Its commands are in desktop/src/update.ts, reached through desktop/src/preload.ts. */
import type { Api, UpdateInfo } from '../types';
import { ApiError } from './errors';

/** A download the desktop app has finished with (desktop/src/downloads.ts). */
export interface DownloadEnd {
  /** What showDownload takes. */
  id: number;
  name: string;
  /** False when it failed part way. */
  saved: boolean;
}

/** What the desktop app's preload script gives its pages. */
interface DesktopBridge {
  invoke(command: string, arg?: unknown): Promise<unknown>;
  onDownloadEnd(listener: (end: DownloadEnd) => void): () => void;
}

const bridge = (window as { kleanDesktop?: DesktopBridge }).kleanDesktop;

/** Whether this page is shown in the Klean desktop app's window. */
export const inDesktopApp = bridge !== undefined;

/** Calls an app command; its errors are plain strings, so they become ApiErrors like the backend's. */
function call<T>(command: string, arg?: unknown): Promise<T> {
  if (!bridge) return Promise.reject(new ApiError('Not in the desktop app.'));
  return (bridge.invoke(command, arg) as Promise<T>).catch((e: unknown) => {
    throw new ApiError(String(e));
  });
}

export const desktopUpdate: Api['update'] = {
  check: () => call<UpdateInfo>('check_update'),
  apply: () => call<{ version: string }>('install_update'),
  restart: () => call<void>('restart_app'),
};

/** The desktop app saves downloads to the Downloads folder without a browser's download bar, so it says when each ends. */
export const desktopDownloads = {
  /** Calls listener with each download that ends; returns what stops it. Outside the app, nothing ever ends. */
  onEnd: (listener: (end: DownloadEnd) => void): (() => void) => bridge?.onDownloadEnd(listener) ?? (() => {}),
  /** Opens the download's folder with the file selected. */
  show: (id: number) => call<void>('show_download', id),
};
