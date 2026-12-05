/* The desktop app (Electron) runs the backend and updates itself, so updates go to the app, not the backend.
   Its commands are in desktop/src/update.ts, reached through desktop/src/preload.ts. */
import type { Api, UpdateInfo } from '../types';
import { ApiError } from './errors';

/** What the desktop app's preload script gives its pages. */
interface DesktopBridge {
  invoke(command: string): Promise<unknown>;
}

const bridge = (window as { kleanDesktop?: DesktopBridge }).kleanDesktop;

/** Whether this page is shown in the Klean desktop app's window. */
export const inDesktopApp = bridge !== undefined;

/** Calls an app command; its errors are plain strings, so they become ApiErrors like the backend's. */
function call<T>(command: string): Promise<T> {
  if (!bridge) return Promise.reject(new ApiError('Not in the desktop app.'));
  return (bridge.invoke(command) as Promise<T>).catch((e: unknown) => {
    throw new ApiError(String(e));
  });
}

export const desktopUpdate: Api['update'] = {
  check: () => call<UpdateInfo>('check_update'),
  apply: () => call<{ version: string }>('install_update'),
  restart: () => call<void>('restart_app'),
};
