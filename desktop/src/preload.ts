// What Klean's pages may ask of the app: its commands (main.ts), and word of
// downloads that have ended (downloads.ts), and nothing else
// (frontend/src/api/desktop.ts). Errors arrive as plain strings.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

type Reply = { value: unknown } | { error: string };

/** config.DOWNLOAD_CHANNEL: a sandboxed preload can only import electron. */
const DOWNLOAD_CHANNEL = 'download_end';

contextBridge.exposeInMainWorld('kleanDesktop', {
  invoke: async (command: string, arg?: unknown): Promise<unknown> => {
    const reply = (await ipcRenderer.invoke(command, arg)) as Reply;
    if ('error' in reply) throw reply.error;
    return reply.value;
  },
  /** Calls listener with each download that ends; returns what stops it. */
  onDownloadEnd: (listener: (end: unknown) => void): (() => void) => {
    const relay = (_: IpcRendererEvent, end: unknown) => listener(end);
    ipcRenderer.on(DOWNLOAD_CHANNEL, relay);
    return () => ipcRenderer.removeListener(DOWNLOAD_CHANNEL, relay);
  },
});
