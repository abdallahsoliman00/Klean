/* The window's side of run_command. The backend sends commands over a WebSocket; each chat's commands
   run in its own Linux machine (unkernel, in a Web Worker), booted on the chat's first command and
   powered off once it has run none for the idle time the backend gives. A chat's files stay on its own
   disk in the browser's private file system, so a machine booted later finds them. */
import type { KernelHandle } from 'unkernel/web';
import { API_ORIGIN, API_PREFIX, SANDBOX } from '../config';

type RunMessage = {
  type: 'run';
  id: string;
  chatId: string;
  command: string;
  timeoutMs: number;
  /** The working directory; none for the user's home. */
  cwd?: string;
  /** stdin, in base64. */
  input?: string;
  /** stdout is bytes, sent back in base64. */
  binary?: boolean;
};
type ServerMessage = { type: 'hello'; idleMs: number } | RunMessage | { type: 'cancel'; id: string };

interface RunResult {
  stdout?: string;
  stderr?: string;
  exitCode?: number | null;
  signal?: number | null;
  timedOut?: boolean;
  error?: string;
}

interface Machine {
  vm: Promise<KernelHandle>;
  /** The chat's commands run one after another. */
  queue: Promise<unknown>;
  running: number;
  idle?: ReturnType<typeof setTimeout>;
}

const machines = new Map<string, Machine>();
/** Machines powering off, by chat: the next one waits, since only one may have the chat's disk open. */
const closing = new Map<string, Promise<void>>();
const cancels = new Map<string, AbortController>();
let idleMs = 0;

const socketUrl = (path: string) => new URL(API_ORIGIN + API_PREFIX + path, location.href).href.replace(/^http/, 'ws');

/** Offers this window to the backend for running commands, and keeps offering it while the window is open. */
export function startSandboxHost() {
  const ws = new WebSocket(socketUrl(SANDBOX.path));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data as string) as ServerMessage;
    if (m.type === 'hello') idleMs = m.idleMs;
    else if (m.type === 'cancel') cancels.get(m.id)?.abort(new Error('The command was stopped.'));
    else void run(m).then((result) => ws.send(JSON.stringify({ type: 'result', id: m.id, ...result })));
  });
  ws.addEventListener('close', () => setTimeout(startSandboxHost, SANDBOX.reconnectMs));
}

async function run(req: RunMessage): Promise<RunResult> {
  const cancel = new AbortController();
  cancels.set(req.id, cancel);
  const m = machineFor(req.chatId);
  m.running++;
  clearTimeout(m.idle);
  const job = m.queue.then(async () => execute(await m.vm, req, cancel.signal));
  m.queue = job.catch(() => {});
  try {
    return await job;
  } catch (err) {
    return { error: failure(cancel.signal.aborted ? cancel.signal.reason : err, req) };
  } finally {
    cancels.delete(req.id);
    if (!--m.running) m.idle = setTimeout(() => void powerOff(req.chatId, m), idleMs);
  }
}

class OutputTooLarge extends Error {}

/** Runs the command on pipes. Past its timeout it is killed and what it printed until then is kept; when it is
    stopped, or prints too much, it is killed and the run fails. The timeout starts once the machine is up. */
async function execute(vm: KernelHandle, req: RunMessage, cancel: AbortSignal): Promise<RunResult> {
  cancel.throwIfAborted();
  const proc = await vm.spawn('sh', ['-c', req.command], { pty: false, cwd: req.cwd || undefined, signal: cancel });
  let timedOut = false;
  let failed: unknown = null;
  let killed = false;
  const kill = () => {
    if (killed) return;
    killed = true;
    proc.kill('SIGKILL');
    // a program it started may hold the pipes open: hang up after a moment, keeping what came before
    setTimeout(() => void proc.close().catch(() => {}), SANDBOX.killGraceMs);
  };
  const timer = setTimeout(() => {
    timedOut = true;
    kill();
  }, req.timeoutMs);
  const onCancel = () => {
    failed = cancel.reason;
    kill();
  };
  cancel.addEventListener('abort', onCancel, { once: true });

  const limit = req.binary ? SANDBOX.maxFileBytes : SANDBOX.maxOutputBytes;
  const collect = async (stream: ReadableStream<Uint8Array>, max: number) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = stream.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      const chunk = r.value;
      size += chunk.length;
      if (size > max) {
        failed ??= new OutputTooLarge();
        kill();
        continue; // read on, so the run ends
      }
      chunks.push(chunk);
    }
    return concat(chunks, size > max ? max : size);
  };
  try {
    const writing = writeInput(proc.stdin, req.input);
    const [stdout, stderr, end] = await Promise.all([collect(proc.stdout, limit), collect(proc.stderr, SANDBOX.maxOutputBytes), proc.ended, writing]);
    if (failed) throw failed;
    const text = new TextDecoder();
    return {
      stdout: req.binary ? toBase64(stdout) : text.decode(stdout),
      stderr: text.decode(stderr),
      exitCode: end.type === 'exit' ? end.code : null,
      signal: end.type === 'signal' ? end.signal : null,
      timedOut,
    };
  } finally {
    clearTimeout(timer);
    cancel.removeEventListener('abort', onCancel);
  }
}

/** Sends the input, then EOF. A program that exits without reading it all is not an error. */
async function writeInput(stdin: WritableStream<Uint8Array | string>, input?: string) {
  const w = stdin.getWriter();
  try {
    if (input) await w.write(fromBase64(input));
    await w.close();
  } catch {
    // EPIPE: it stopped reading
  }
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c.subarray(0, size - at), at);
    at += c.length;
  }
  return out;
}

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function machineFor(chatId: string): Machine {
  let m = machines.get(chatId);
  if (!m) {
    const vm = boot(chatId);
    m = { vm, queue: vm, running: 0 };
    machines.set(chatId, m);
    const self = m;
    vm.catch(() => machines.get(chatId) === self && machines.delete(chatId)); // the next command tries again
  }
  return m;
}

async function boot(chatId: string): Promise<KernelHandle> {
  await closing.get(chatId);
  const { checkSupport, createKernel } = await import('unkernel/web');
  const support = await checkSupport();
  if (!support.ok) throw new Error(`This browser can't run the machine: ${support.problems.join('; ')}`);
  return createKernel({
    worker: true,
    distro: new URL(SANDBOX.image, document.baseURI).href,
    disks: [{ kind: 'data', template: 'bundled', backend: 'opfs', name: SANDBOX.diskName(chatId), size: SANDBOX.diskBytes }],
    net: { kind: 'net', backend: { kind: 'wisp', servers: socketUrl(SANDBOX.wispPath) } },
  });
}

/** Powers the chat's machine off, writing its disk out first. */
async function powerOff(chatId: string, m: Machine) {
  if (machines.get(chatId) !== m || m.running) return;
  machines.delete(chatId);
  const done = (async () => {
    const vm = await m.vm.catch(() => null);
    if (!vm) return;
    await vm.sync().catch(() => {});
    vm.exec('sudo', ['-n', 'poweroff']).catch(() => {}); // its connection drops as the machine goes down
    const stopped = await Promise.race([vm.exited.then(() => true), new Promise((r) => setTimeout(r, SANDBOX.shutdownMs, false))]);
    if (!stopped) vm.stop();
  })();
  closing.set(chatId, done);
  await done;
  if (closing.get(chatId) === done) closing.delete(chatId);
}

function failure(err: unknown, req: RunMessage): string {
  if (err instanceof OutputTooLarge) {
    const max = req.binary ? SANDBOX.maxFileBytes : SANDBOX.maxOutputBytes;
    return `The command printed more than ${max >> 20} MB and was stopped.`;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return msg || 'The command could not run.';
}
