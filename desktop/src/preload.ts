// What Klean's pages may ask of the app: its update commands, and nothing
// else (frontend/src/api/desktop.ts). Errors arrive as plain strings.

import { contextBridge, ipcRenderer } from 'electron';

type Reply = { value: unknown } | { error: string };

contextBridge.exposeInMainWorld('kleanDesktop', {
  invoke: async (command: string): Promise<unknown> => {
    const reply = (await ipcRenderer.invoke(command)) as Reply;
    if ('error' in reply) throw reply.error;
    return reply.value;
  },
});
