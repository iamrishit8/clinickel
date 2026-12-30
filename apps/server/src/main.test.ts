import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url));

function run(env: Record<string, string>) {
  const child = spawn(process.execPath, [MAIN], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const nextLog = async () => JSON.parse((await lines.next()).value ?? '{}');
  return { child, nextLog };
}

describe('server process', () => {
  it.each(['cloud', 'hub'])('serves health in %s mode and stops cleanly', async (mode) => {
    const { child, nextLog } = run({
      CLINICKEL_MODE: mode,
      CLINICKEL_HOST: '127.0.0.1',
      CLINICKEL_PORT: '0',
    });
    try {
      const started = await nextLog();
      expect(started).toMatchObject({ event: 'server started', mode });
      const response = await fetch(`http://127.0.0.1:${started.port}/health/ready`);
      expect(response.status).toBe(200);
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      expect(await exited).toEqual([0, null]);
    } finally {
      child.kill('SIGKILL');
    }
  });

  it('refuses to start without a mode', async () => {
    const { child, nextLog } = run({});
    const exited = once(child, 'exit');
    expect(await nextLog()).toMatchObject({ variables: ['CLINICKEL_MODE'] });
    expect(await exited).toEqual([1, null]);
  });
});
