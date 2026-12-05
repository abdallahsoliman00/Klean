/* The window's side of run_command. The backend sends commands over a WebSocket; each chat's commands
   run in its own Linux machine (unkernel, in a Web Worker), booted on the chat's first command and
   powered off once it has run none for the idle time the backend gives. A chat's files stay on its own
   disk in the browser's private file system, so a machine booted later finds them. */
import type { ExecResult, KernelHandle } from 'unkernel/web';
import { API_ORIGIN, API_PREFIX, SANDBOX } from '../config';

type ServerMessage =
  | { type: 'hello'; idleMs: number }
  | { type: 'run'; id: string; chatId: string; command: string; timeoutMs: number }
  | { type: 'cancel'; id: string };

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
    else void run(m.id, m.chatId, m.command, m.timeoutMs).then((result) => ws.send(JSON.stringify({ type: 'result', id: m.id, ...result })));
  });
  ws.addEventListener('close', () => setTimeout(startSandboxHost, SANDBOX.reconnectMs));
}

async function run(id: string, chatId: string, command: string, timeoutMs: number) {
  const cancel = new AbortController();
  cancels.set(id, cancel);
  const m = machineFor(chatId);
  m.running++;
  clearTimeout(m.idle);
  const job = m.queue.then(async () => {
    const vm = await m.vm;
    // The timeout starts once the machine is up: booting isn't the command's time.
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(timeoutMs)]);
    try {
      return (await vm.exec('sh', ['-c', command], { signal, maxBuffer: SANDBOX.maxOutputBytes })) as ExecResult;
    } catch (err) {
      throw signal.aborted ? signal.reason : err;
    }
  });
  m.queue = job.catch(() => {});
  try {
    const { stdout, stderr, exitCode, signal } = await job;
    return { stdout, stderr, exitCode, signal };
  } catch (err) {
    return { error: failure(err, timeoutMs) };
  } finally {
    cancels.delete(id);
    if (!--m.running) m.idle = setTimeout(() => void powerOff(chatId, m), idleMs);
  }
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

function failure(err: unknown, timeoutMs: number): string {
  if (err instanceof DOMException && err.name === 'TimeoutError') return `The command ran longer than ${timeoutMs / 1000} seconds and was stopped.`;
  const msg = err instanceof Error ? err.message : String(err);
  if ((err as { code?: string })?.code === 'ENOBUFS') return `The command printed more than ${SANDBOX.maxOutputBytes >> 20} MB and was stopped.`;
  return msg || 'The command could not run.';
}
