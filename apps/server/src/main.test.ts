import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { startLocalDatabase } from '@clinickel/db';
import { describe, expect, it } from 'vitest';

const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url));
const SLOW = 90_000;

function run(env: Record<string, string>) {
  const child = spawn(process.execPath, [MAIN], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const nextLog = async () => JSON.parse((await lines.next()).value ?? '{}');
  return { child, nextLog };
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

async function withDataDir(work: (dataDir: string) => Promise<void>): Promise<void> {
  const dataDir = await mkdtemp(join(tmpdir(), 'clinickel-server-'));
  try {
    await work(dataDir);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function expectReadyThenCleanStop(env: Record<string, string>, seeded: boolean) {
  const { child, nextLog } = run({ CLINICKEL_HOST: '127.0.0.1', CLINICKEL_PORT: '0', ...env });
  try {
    if (seeded) expect(await nextLog()).toMatchObject({ event: 'demo clinic seeded' });
    const started = await nextLog();
    expect(started).toMatchObject({ event: 'server started', mode: env.CLINICKEL_MODE });
    const response = await fetch(`http://127.0.0.1:${started.port}/health/ready`);
    expect(await response.json()).toMatchObject({
      status: 'ok',
      checks: [{ name: 'database', status: 'ok' }],
    });
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    expect(await exited).toEqual([0, null]);
  } finally {
    child.kill('SIGTERM');
  }
}

describe('server process', () => {
  it(
    'runs as a hub with its own database and the demo clinic, offline',
    () =>
      withDataDir(async (dataDir) => {
        await expectReadyThenCleanStop(
          {
            CLINICKEL_MODE: 'hub',
            CLINICKEL_DATA_DIR: dataDir,
            CLINICKEL_DATABASE_PORT: String(await freePort()),
            CLINICKEL_SEED_DEMO: 'true',
          },
          true,
        );
      }),
    SLOW,
  );

  it(
    'runs as a cloud against a given database',
    () =>
      withDataDir(async (dataDir) => {
        const local = await startLocalDatabase({ dataDir, port: await freePort() });
        try {
          await expectReadyThenCleanStop(
            {
              CLINICKEL_MODE: 'cloud',
              CLINICKEL_DATABASE_URL: local.url,
              CLINICKEL_DATABASE_ADMIN_URL: local.adminUrl,
            },
            false,
          );
        } finally {
          await local.stop();
        }
      }),
    SLOW,
  );

  it('refuses to start without a mode', async () => {
    const { child, nextLog } = run({});
    const exited = once(child, 'exit');
    expect(await nextLog()).toMatchObject({ variables: ['CLINICKEL_MODE'] });
    expect(await exited).toEqual([1, null]);
  });
});
