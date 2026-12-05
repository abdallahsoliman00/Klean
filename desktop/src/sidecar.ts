// The Go server behind the window: started with the app on a free port with
// a fresh token, and stopped with it.
//
// The server holds the other end of its stdin (--managed): closing it asks
// the server to stop, saving the replies it is writing. If this app dies
// instead, the pipe closes all the same, so the server never outlives it.

import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { app } from 'electron';
import * as config from './config';

/** A port nobody listens on right now. The server takes it a moment later. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, config.HOST, () => {
      const address = probe.address();
      probe.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

/** Where the server's pages are, e.g. "http://127.0.0.1:51234". */
export function origin(port: number): string {
  return `http://${config.HOST}:${port}`;
}

export class Sidecar {
  private child: ChildProcess | null;
  private exitStatus: string | null = null;
  private spawnError: string | null = null;
  private exited: Promise<void>;
  /** The start of what the server wrote to stderr, to explain a failed start. */
  private stderr = '';
  private readonly token = randomBytes(config.TOKEN_BYTES).toString('hex');

  /** Starts the server on port. Throws with a message for the loading page if it can't. */
  constructor(private readonly port: number) {
    const exe = serverPath();
    const child = spawn(exe, ['--managed', '--host', config.HOST, '--port', String(port)], {
      env: { ...process.env, [config.TOKEN_ENV]: this.token },
      stdio: ['pipe', 'ignore', 'pipe'],
      // a console program started from a windowed app would get a console window of its own on Windows
      windowsHide: true,
    });
    this.exited = new Promise((resolve) => {
      child.once('error', (e) => {
        this.spawnError = `Can't start Klean's server (${exe}): ${e.message}`;
        resolve();
      });
      child.once('exit', (code, signal) => {
        this.exitStatus ??= signal ? `signal: ${signal}` : `exit status: ${code}`;
        resolve();
      });
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      if (this.stderr.length < config.STDERR_MAX) this.stderr += chunk;
    });
    this.child = child;
  }

  /** Waits until the server answers, or says why it never will. */
  async waitReady(): Promise<void> {
    const deadline = Date.now() + config.READY_TIMEOUT;
    for (;;) {
      if (this.spawnError !== null) throw new Error(this.spawnError);
      if (this.exitStatus !== null) {
        throw new Error(`Klean's server stopped (${this.exitStatus}).\n\n${this.stderr.trim()}`);
      }
      if (await isUp(this.port)) return;
      if (Date.now() > deadline) throw new Error("Klean's server didn't start in time.");
      await sleep(config.READY_POLL);
    }
  }

  /** The page that hands the window its token and goes on to the UI. */
  sessionUrl(): string {
    return `${origin(this.port)}${config.SESSION_PATH}?${config.TOKEN_PARAM}=${this.token}`;
  }

  /** Asks the server to stop, and kills it if it doesn't in time. */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;
    child.stdin?.end();
    const stopped = await Promise.race([this.exited.then(() => true), sleep(config.STOP_GRACE).then(() => false)]);
    if (!stopped) {
      child.kill('SIGKILL');
      await this.exited;
    }
  }
}

/** The server is in the app's resources once packaged, and in desktop/binaries before. */
function serverPath(): string {
  const ext = process.platform === 'win32' ? '.exe' : '';
  if (app.isPackaged) return join(process.resourcesPath, config.SERVER_NAME + ext);
  return join(app.getAppPath(), config.DEV_SERVER_DIR, `${config.SERVER_NAME}-${process.arch}${ext}`);
}

/** Whether Klean's server answers on port. */
function isUp(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const req = get({ host: config.HOST, port, path: config.HEALTH_PATH, timeout: config.HEALTH_TIMEOUT }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => resolve(res.statusCode === 200 && body.includes(config.HEALTH_APP)));
      res.on('error', () => resolve(false));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
