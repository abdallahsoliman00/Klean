// The windows' zoom: Ctrl + (or =), Ctrl - and Ctrl 0 (Cmd on macOS), as in a
// browser. One level for every window, kept in the app's data folder so it
// lasts across restarts.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, type WebContents } from 'electron';
import * as config from './config';

let factor: number | null = null;

/** Keeps contents at the saved zoom and lets its keys change it. */
export function track(contents: WebContents): void {
  // Chromium zooms per site, and the server's port changes each run, so the level is set on every load
  contents.on('did-navigate', () => contents.setZoomFactor(current()));
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && byKey(contents, input)) event.preventDefault();
  });
}

/** Zooms for the zoom keys; says whether input was one of them. Handled
    here on macOS too, in place of its menu's, so the level is saved. */
function byKey(contents: WebContents, input: Electron.Input): boolean {
  const mod = process.platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta;
  if (!mod || input.alt) return false;
  const steps = config.ZOOM_FACTORS;
  const now = current();
  let next: number | undefined;
  if (input.key === '+' || input.key === '=') next = steps.find((f) => f > now + 0.001);
  else if (input.key === '-' || input.key === '_') next = steps.findLast((f) => f < now - 0.001);
  else if (input.key === '0') next = 1;
  else return false;
  if (next !== undefined && next !== now) set(contents, next);
  return true;
}

function set(contents: WebContents, next: number): void {
  factor = next;
  contents.setZoomFactor(next);
  try {
    writeFileSync(file(), JSON.stringify({ factor: next }));
  } catch {
    // not saved: the level still holds until the app quits
  }
}

/** The saved level, read once; 1 if there is none or it isn't one of the steps. */
function current(): number {
  if (factor === null) {
    try {
      const saved = (JSON.parse(readFileSync(file(), 'utf8')) as { factor?: unknown }).factor;
      factor = typeof saved === 'number' && config.ZOOM_FACTORS.includes(saved) ? saved : 1;
    } catch {
      factor = 1;
    }
  }
  return factor;
}

function file(): string {
  return join(app.getPath('userData'), config.ZOOM_FILE);
}
