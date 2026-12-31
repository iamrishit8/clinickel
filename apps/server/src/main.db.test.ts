import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { get } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  connectDatabase,
  DEMO_CLINIC_ID,
  findClinic,
  insertSyncHub,
  listMemberships,
  seedDemoClinic,
  startLocalDatabase,
} from '@clinickel/db';
import { freePort } from '@clinickel/db/testing';
import { describe, expect, it } from 'vitest';
import { newHubKey } from './sync/key.ts';

const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url));
const SLOW = 90_000;

function run(env: Record<string, string>) {
  const child = spawn(process.execPath, [MAIN], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const nextLog = async () => JSON.parse((await lines.next()).value ?? '{}');
  return { child, nextLog };
}

/** Reads a server's log until this line, failing on the first sign of trouble. */
async function waitFor({ nextLog }: ReturnType<typeof run>, event: string): Promise<void> {
  for (;;) {
    const line = await nextLog();
    if (line.event === event) return;
    if (!line.event || line.level === 'error' || line.event === 'sync with the cloud failed') {
      throw new Error(`Waiting for "${event}", got ${JSON.stringify(line)}`);
    }
  }
}

async function withDataDir(work: (dataDir: string) => Promise<void>): Promise<void> {
  const dataDir = await mkdtemp(join(tmpdir(), 'clinickel-server-'));
  try {
    await work(dataDir);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

function statusOver(port: number, ca: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path: '/health/ready', ca, agent: false }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
}

async function expectReadyThenCleanStop(env: Record<string, string>, seeded: boolean) {
  const { child, nextLog } = run({
    CLINICKEL_HOST: '127.0.0.1',
    CLINICKEL_PORT: '0',
    CLINICKEL_HTTPS_PORT: '0',
    ...env,
  });
  try {
    if (seeded) expect(await nextLog()).toMatchObject({ event: 'demo clinic seeded' });
    let started = await nextLog();
    // A checkout without a built web app warns about that first.
    if (started.event === 'web app not built, serving the API only') started = await nextLog();
    expect(started).toMatchObject({ event: 'server started', mode: env.CLINICKEL_MODE });
    const response = await fetch(`http://127.0.0.1:${started.port}/health/ready`);
    expect(await response.json()).toMatchObject({
      status: 'ok',
      checks: [{ name: 'database', status: 'ok' }],
    });
    // A hub also answers over HTTPS, with a certificate from its own authority.
    if (env.CLINICKEL_MODE === 'hub') {
      const dataDir = env.CLINICKEL_DATA_DIR ?? '';
      const ca = await readFile(join(dataDir, 'tls', 'authority.crt'), 'utf8');
      expect(await statusOver(started.httpsPort, ca)).toBe(200);
    } else expect(started).not.toHaveProperty('httpsPort');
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

  it(
    'fills a hub from the cloud, between two real servers',
    () =>
      withDataDir((cloudDir) =>
        withDataDir(async (hubDir) => {
          const cloud = await startLocalDatabase({ dataDir: cloudDir, port: await freePort() });
          const hubPort = await freePort();
          const { key, keyHash } = newHubKey(DEMO_CLINIC_ID);
          try {
            const database = await connectDatabase(cloud.url, { onError: () => {} });
            await seedDemoClinic(database);
            await database.withTenant(DEMO_CLINIC_ID, (tx) =>
              insertSyncHub(tx, { clinicId: DEMO_CLINIC_ID, name: 'Test', keyHash }),
            );
            await database.close();

            const port = await freePort();
            const local = { CLINICKEL_HOST: '127.0.0.1', CLINICKEL_HTTPS_PORT: '0' };
            const cloudServer = run({
              ...local,
              CLINICKEL_PORT: String(port),
              CLINICKEL_MODE: 'cloud',
              CLINICKEL_DATABASE_URL: cloud.url,
            });
            const servers = [cloudServer];
            try {
              await waitFor(cloudServer, 'server started');
              const hubServer = run({
                ...local,
                CLINICKEL_PORT: '0',
                CLINICKEL_MODE: 'hub',
                CLINICKEL_DATA_DIR: hubDir,
                CLINICKEL_DATABASE_PORT: String(hubPort),
                CLINICKEL_CLOUD_URL: `http://127.0.0.1:${port}`,
                CLINICKEL_SYNC_KEY: key,
              });
              servers.push(hubServer);
              await waitFor(hubServer, 'synced with the cloud');
            } finally {
              for (const { child } of servers.reverse()) {
                const exited = once(child, 'exit');
                child.kill('SIGTERM');
                await exited;
              }
            }

            const hub = await startLocalDatabase({ dataDir: hubDir, port: hubPort });
            const copy = await connectDatabase(hub.url, { onError: () => {} });
            try {
              const state = await copy.withTenant(DEMO_CLINIC_ID, async (tx) => ({
                clinic: (await findClinic(tx))?.id,
                staff: (await listMemberships(tx)).length,
              }));
              expect(state.clinic).toBe(DEMO_CLINIC_ID);
              expect(state.staff).toBeGreaterThan(5);
            } finally {
              await copy.close();
              await hub.stop();
            }
          } finally {
            await cloud.stop();
          }
        }),
      ),
    SLOW,
  );

  it('refuses to start without a mode', async () => {
    const { child, nextLog } = run({});
    const exited = once(child, 'exit');
    expect(await nextLog()).toMatchObject({ variables: ['CLINICKEL_MODE'] });
    expect(await exited).toEqual([1, null]);
  });
});
