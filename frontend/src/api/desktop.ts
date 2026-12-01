/* The desktop app (Tauri) runs the backend and updates itself, so updates go to the app, not the backend.
   Its commands are in desktop/src-tauri/src/update.rs. */
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Api, UpdateInfo } from '../types';
import { ApiError } from './errors';

/** Whether this page is shown in the Klean desktop app's window. */
export const inDesktopApp = isTauri();

/** Calls an app command; its errors are plain strings, so they become ApiErrors like the backend's. */
function call<T>(command: string): Promise<T> {
  return invoke<T>(command).catch((e: unknown) => {
    throw new ApiError(String(e));
  });
}

export const desktopUpdate: Api['update'] = {
  check: () => call<UpdateInfo>('check_update'),
  apply: () => call<{ version: string }>('install_update'),
  restart: () => call<void>('restart_app'),
};
