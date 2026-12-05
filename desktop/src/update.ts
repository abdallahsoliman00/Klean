// Updating the app through electron-updater, for the update banner
// (frontend/src/api/desktop.ts). The banner expects what the server's
// /api/update gives the single executable.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import * as config from './config';

/** The shape of the backend's updateInfo (backend/internal/server/update.go). */
interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  page: string;
}

interface Installed {
  version: string;
}

autoUpdater.autoDownload = false;
autoUpdater.logger = null;

let downloaded = false;

/** Whether a newer release exists. A build that isn't packaged, or one made
    without a place to look for updates, never offers one. */
export async function checkUpdate(): Promise<UpdateInfo> {
  const info: UpdateInfo = { current: app.getVersion(), latest: '', available: false, page: '' };
  if (!updatesEnabled()) return info;
  const found = await autoUpdater.checkForUpdates();
  if (found?.isUpdateAvailable) {
    const { version } = found.updateInfo;
    info.latest = tag(version);
    info.page = `${config.RELEASE_PAGE}${version}`;
    info.available = true;
  }
  return info;
}

/** Downloads the latest release and checks it against the release's checksum;
    it is installed when the app restarts (restartApp) or quits. */
export async function installUpdate(): Promise<Installed> {
  if (!updatesEnabled()) throw new Error("This build of Klean doesn't update itself.");
  const found = await autoUpdater.checkForUpdates();
  if (!found?.isUpdateAvailable) throw new Error('Klean is already up to date.');
  await autoUpdater.downloadUpdate();
  downloaded = true;
  return { version: tag(found.updateInfo.version) };
}

/** Starts the app again, on the version just installed. The server stops on
    the way out (see main.ts). */
export function restartApp(): void {
  if (downloaded) {
    autoUpdater.quitAndInstall(true, true);
    return;
  }
  app.relaunch();
  app.quit();
}

/** electron-builder writes app-update.yml, where to look for updates, into packaged builds. */
function updatesEnabled(): boolean {
  return app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'));
}

/** A version as the release tags it, like the single executable shows it. */
function tag(version: string): string {
  return `v${version}`;
}
