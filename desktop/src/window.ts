// Klean's windows. They show the Go server's pages; a link anywhere else
// (a release page, a source in a chat) opens in the default browser.

import { join } from 'node:path';
import { app, BrowserWindow, type BrowserWindowConstructorOptions, session, shell, type WebContents } from 'electron';
import * as config from './config';

let main: BrowserWindow | null = null;
/** Why Klean couldn't start, kept for the loading page if it hasn't loaded yet. */
let startError: string | null = null;

/** Opens the main window on the loading page. origin is the server's, the
    only place its windows may go. */
export function createMain(origin: string): BrowserWindow {
  main = new BrowserWindow(options());
  applyRules(main.webContents, origin);
  main.webContents.on('did-finish-load', () => {
    if (main && isLoadingPage(main.webContents.getURL())) putError(main);
  });
  main.on('closed', () => (main = null));
  void main.loadFile(join(app.getAppPath(), config.LOADING_PAGE));
  return main;
}

/** Shows the main window of the copy already running, for a second launch. */
export function focusMain(): void {
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

/** Puts message on the loading page in place of "Starting…". */
export function showError(window: BrowserWindow, message: string): void {
  startError = message;
  putError(window);
}

function putError(window: BrowserWindow): void {
  if (startError === null || window.isDestroyed()) return;
  void window.webContents.executeJavaScript(`showError(${JSON.stringify(startError)})`).catch(() => {});
}

/** A report or file saved from Klean goes to the Downloads folder, under the name the page gave it. */
export function saveDownloadsToFolder(): void {
  session.defaultSession.on('will-download', (_, item) => {
    item.setSavePath(join(app.getPath('downloads'), item.getFilename()));
  });
}

/** The look of every Klean window, and what its pages may reach of the app (preload.ts). */
function options(): BrowserWindowConstructorOptions {
  return {
    title: config.WINDOW_TITLE,
    ...config.WINDOW_SIZE,
    ...config.WINDOW_MIN_SIZE,
    icon: process.platform === 'linux' ? join(app.getAppPath(), config.WINDOW_ICON) : undefined,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Chromium's own PDF viewer, which shows the PDFs agents make (FileView.tsx)
      plugins: true,
    },
  };
}

/** Klean's rules for a window: it stays on origin (or the app's own loading
    page), sends other links to the browser, and opens Klean's own links in
    another window like itself. */
function applyRules(contents: WebContents, origin: string): void {
  contents.on('will-navigate', (event, url) => {
    if (!isOurs(url, origin)) {
      event.preventDefault();
      openInBrowser(url);
    }
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (!isOurs(url, origin)) {
      openInBrowser(url);
      return { action: 'deny' };
    }
    return { action: 'allow', overrideBrowserWindowOptions: options() };
  });
  contents.on('did-create-window', (window) => applyRules(window.webContents, origin));
}

/** Whether url is one of Klean's pages: the server's, or the loading page the app serves itself. */
export function isOurs(url: string, origin: string): boolean {
  return isServerPage(url, origin) || isLoadingPage(url);
}

/** Whether url is one of the server's pages, the only ones that may call the app's commands. */
export function isServerPage(url: string, origin: string): boolean {
  return parse(url)?.origin === origin;
}

function isLoadingPage(url: string): boolean {
  return parse(url)?.protocol === 'file:';
}

function openInBrowser(url: string): void {
  const parsed = parse(url);
  if (parsed && config.EXTERNAL_PROTOCOLS.includes(parsed.protocol)) void shell.openExternal(parsed.href);
}

function parse(url: string): URL | null {
  return URL.canParse(url) ? new URL(url) : null;
}
