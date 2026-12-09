import { spawn, type ChildProcess } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { t, type ResolvedLocale } from '../shared/i18n';

export type Fields = Record<string, unknown>;

export type SessionErrorKind =
  | 'browserMissing'
  | 'disconnected'
  | 'timedOut'
  | 'protocolError'
  | 'paused'
  | 'unavailable';

export class SessionError extends Error {
  readonly kind: SessionErrorKind;
  readonly detail?: string;

  constructor(kind: SessionErrorKind, detail?: string) {
    super(detail ?? kind);
    this.name = 'SessionError';
    this.kind = kind;
    this.detail = detail;
  }

  localizedMessage(locale: ResolvedLocale): string {
    switch (this.kind) {
      case 'browserMissing':
        return t(locale, 'Could not find the Chromium executable.');
      case 'disconnected':
        return t(locale, 'The Chromium connection closed.');
      case 'timedOut':
        return t(locale, 'Chromium timed out (%@).', this.detail ?? '');
      case 'protocolError':
        return this.detail ?? t(locale, 'Chromium command failed.');
      case 'paused':
        return t(locale, 'InstagramDM will reconnect when its window is active.');
      case 'unavailable':
        return t(locale, this.detail ?? 'Chromium command failed.');
    }
  }
}

export function formatError(error: unknown, locale: ResolvedLocale): string {
  if (error instanceof SessionError) {
    return error.localizedMessage(locale);
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new AbortError());
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class AbortError extends Error {
  constructor() {
    super('Aborted');
    this.name = 'AbortError';
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof AbortError || (error instanceof Error && error.name === 'AbortError');
}

interface PendingCall {
  resolve: (result: Fields) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class DevTools {
  private proc: ChildProcess | null = null;
  private pipeIn: Writable | null = null;
  private pipeOut: Readable | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private nextID = 0;
  private pending = new Map<number, PendingCall>();
  private _connected = false;

  onEvent?: (event: Fields) => void;
  onDisconnect?: () => void;

  get connected(): boolean {
    return this._connected;
  }

  start(executable: string, profileDir: string, loginURL?: string): void {
    const args: string[] = [
      '--remote-debugging-pipe',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-sync',
    ];

    if (loginURL) {
      args.push(loginURL);
    } else {
      args.push('--headless=new', '--disable-extensions', '--window-size=1280,900', 'about:blank');
    }

    // Chromium reads CDP commands from fd 3 and writes NUL-delimited JSON responses to fd 4.
    // On Windows, Node.js libuv maps stdio[3] and stdio[4] into CRT STARTUPINFO.lpReserved2.
    const child = spawn(executable, args, {
      stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
      windowsHide: !loginURL,
    });

    const pipeIn = child.stdio[3] as Writable | null;
    const pipeOut = child.stdio[4] as Readable | null;
    if (!pipeIn || !pipeOut) {
      child.kill();
      throw new SessionError('disconnected');
    }

    this.proc = child;
    this.pipeIn = pipeIn;
    this.pipeOut = pipeOut;
    this._connected = true;

    pipeIn.on('error', () => {
      this.disconnect();
    });

    pipeOut.on('data', (chunk: Buffer) => {
      this.receive(chunk);
    });
    pipeOut.on('end', () => {
      this.disconnect();
    });
    pipeOut.on('error', () => {
      this.disconnect();
    });

    child.on('error', () => {
      this.disconnect();
    });
    child.on('exit', () => {
      this.disconnect();
    });
  }

  call(method: string, params: Fields = {}, session?: string): Promise<Fields> {
    return new Promise<Fields>((resolve, reject) => {
      if (!this._connected) {
        reject(new SessionError('disconnected'));
        return;
      }
      this.nextID += 1;
      const id = this.nextID;
      const timer = setTimeout(() => {
        const entry = this.pending.get(id);
        if (entry) {
          this.pending.delete(id);
          entry.reject(new SessionError('timedOut', method));
        }
      }, 12_000);

      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write(method, params, id, session);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new SessionError('disconnected'));
      }
    });
  }

  post(method: string, params: Fields = {}, session?: string): void {
    this.nextID += 1;
    try {
      this.write(method, params, this.nextID, session);
    } catch {
      // ignore fire-and-forget write errors
    }
  }

  async stop(): Promise<void> {
    this.onDisconnect = undefined;
    this.post('Browser.close');
    try {
      this.pipeIn?.end();
    } catch {
      // ignore
    }

    const child = this.proc;
    if (child && child.exitCode === null && !child.killed) {
      for (let i = 0; i < 40; i += 1) {
        if (child.exitCode !== null) break;
        await sleep(50).catch(() => {});
      }
      if (child.exitCode === null) {
        try {
          child.kill();
        } catch {
          // ignore
        }
        for (let i = 0; i < 40; i += 1) {
          if (child.exitCode !== null) break;
          await sleep(50).catch(() => {});
        }
      }
    }
    this.disconnect();
  }

  private write(method: string, params: Fields, id: number, session?: string): void {
    if (!this._connected || !this.pipeIn || this.pipeIn.destroyed) {
      throw new SessionError('disconnected');
    }
    const payload: Fields = { id, method, params };
    if (session) payload.sessionId = session;
    const raw = Buffer.from(JSON.stringify(payload) + '\0', 'utf8');
    this.pipeIn.write(raw);
  }

  private receive(chunk: Buffer): void {
    if (!this._connected) return;
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    let start = 0;
    while (true) {
      const end = this.buffer.indexOf(0, start);
      if (end === -1) break;
      const slice = this.buffer.subarray(start, end);
      start = end + 1;
      let message: Fields;
      try {
        message = JSON.parse(slice.toString('utf8')) as Fields;
      } catch {
        continue;
      }
      if (typeof message.id === 'number') {
        const entry = this.pending.get(message.id);
        if (!entry) continue;
        this.pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error && typeof message.error === 'object') {
          const errMsg = (message.error as Fields).message;
          if (typeof errMsg === 'string') {
            entry.reject(new SessionError('protocolError', errMsg));
          } else {
            entry.reject(new SessionError('unavailable', 'Chromium command failed.'));
          }
        } else {
          entry.resolve((message.result as Fields) ?? {});
        }
      } else {
        this.onEvent?.(message);
      }
    }
    if (start > 0) {
      this.buffer = this.buffer.subarray(start);
    }
  }

  private disconnect(): void {
    if (!this._connected) return;
    this._connected = false;
    try {
      this.pipeIn?.destroy();
    } catch {
      // ignore
    }
    try {
      this.pipeOut?.destroy();
    } catch {
      // ignore
    }
    const calls = Array.from(this.pending.values());
    this.pending.clear();
    for (const entry of calls) {
      clearTimeout(entry.timer);
      entry.reject(new SessionError('disconnected'));
    }
    this.onDisconnect?.();
  }
}
