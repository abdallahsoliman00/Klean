// Klean in its own window: starts the Go server (sidecar.ts), shows its UI,
// and stops the server when the app quits, after its last window closes.

import { app, ipcMain, Menu } from 'electron';
import { type Command, COMMANDS } from './config';
import { showDownload, trackDownloads } from './downloads';
import { freePort, origin, Sidecar } from './sidecar';
import { checkUpdate, installUpdate, restartApp } from './update';
import * as window from './window';

const handlers: Record<Command, (arg: unknown) => unknown> = {
  check_update: checkUpdate,
  install_update: installUpdate,
  restart_app: restartApp,
  show_download: showDownload,
};

let server: Sidecar | null = null;

// first, so a second launch only brings this one forward
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on('second-instance', () => window.focusMain());
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', stopServer);
  void app.whenReady().then(start);
}

async function start(): Promise<void> {
  // macOS keeps its menu, for copy and paste; elsewhere the window has none
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  trackDownloads();
  const port = await freePort();
  const serverOrigin = origin(port);
  for (const command of COMMANDS) {
    ipcMain.handle(command, async (event, arg: unknown) => {
      // only the server's pages may call the app's commands
      if (!window.isServerPage(event.senderFrame?.url ?? '', serverOrigin)) return { error: 'Not allowed.' };
      try {
        return { value: await handlers[command](arg) };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    });
  }
  const main = window.createMain(serverOrigin);
  try {
    server = new Sidecar(port);
    await server.waitReady();
    void main.loadURL(server.sessionUrl()).catch(() => {});
  } catch (e) {
    window.showError(main, e instanceof Error ? e.message : String(e));
  }
}

/** Holds the quit until the server has stopped, so it can save what it is writing. */
function stopServer(event: Electron.Event): void {
  const stopping = server;
  if (!stopping) return;
  server = null;
  event.preventDefault();
  void stopping.stop().finally(() => app.quit());
}
