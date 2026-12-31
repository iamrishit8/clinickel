/** One run of a release's server, as a child that can be asked to stop. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Settings } from './layout.ts';

const STOP_LIMIT_MS = 20_000;

/** A release carries the Node it was built for. */
export function runtimeOf(releaseDir: string): string {
  const own = join(releaseDir, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
  return existsSync(own) ? own : process.execPath;
}

export interface ServerProcess {
  /** Resolves when it has ended, for any reason. */
  exited: Promise<void>;
  running(): boolean;
  stop(): Promise<void>;
}

export function startServer(
  releaseDir: string,
  env: Settings,
  output: (text: string) => void,
): ServerProcess {
  const child = spawn(runtimeOf(releaseDir), [join(releaseDir, 'server', 'main.mjs')], {
    env: { ...process.env, ...env },
    // The channel carries the request to stop, on Windows too.
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout?.on('data', (data: Buffer) => output(data.toString()));
  child.stderr?.on('data', (data: Buffer) => output(data.toString()));
  let running = true;
  const exited = new Promise<void>((done) => {
    const ended = () => {
      running = false;
      done();
    };
    child.once('exit', ended);
    child.once('error', ended);
  });
  return {
    exited,
    running: () => running,
    async stop() {
      if (!running) return;
      if (child.connected) child.send('stop', () => {});
      else child.kill();
      const force = setTimeout(() => child.kill('SIGKILL'), STOP_LIMIT_MS);
      await exited;
      clearTimeout(force);
    },
  };
}
