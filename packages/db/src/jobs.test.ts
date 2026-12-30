import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@clinickel/core';
import { expect, it } from 'vitest';
import { connectDatabase } from './database.ts';
import { startLocalDatabase } from './embedded.ts';
import type { OutboxJob } from './jobs.ts';
import { appendAudit, findBrokenAuditEntries } from './records.ts';
import { clinics } from './schema/index.ts';

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

// The real server, where the restricted user and several connections matter.
it('queues with the transaction and keeps the audit chain whole under concurrent writes', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'clinickel-jobs-'));
  const errors: Error[] = [];
  const local = await startLocalDatabase({ dataDir, port: await freePort() });
  try {
    const database = await connectDatabase(local.url, { onError: (error) => errors.push(error) });
    try {
      const clinicId = newId();
      const job = () => ({ clinicId, eventId: newId() });
      const dropped = job();
      const kept = job();
      await expect(
        database.withTenant(clinicId, async (tx) => {
          await database.jobs.enqueueOutbox(tx, dropped);
          throw new Error('roll back');
        }),
      ).rejects.toThrow('roll back');
      await database.withTenant(clinicId, (tx) => database.jobs.enqueueOutbox(tx, kept));

      const done: OutboxJob[] = [];
      await database.jobs.workOutbox(async (data) => void done.push(data));
      await expect.poll(() => done, { timeout: 20_000 }).toEqual([kept]);

      await database.withTenant(clinicId, (tx) =>
        tx.insert(clinics).values({ id: clinicId, name: 'Test' }),
      );
      await Promise.all(
        Array.from({ length: 20 }, () =>
          database.withTenant(clinicId, (tx) =>
            appendAudit(tx, [
              {
                clinicId,
                actorKind: 'system',
                action: 'test.write',
                entityType: 'test',
                entityId: newId(),
              },
            ]),
          ),
        ),
      );
      expect(await database.withTenant(clinicId, findBrokenAuditEntries)).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await database.close();
    }
  } finally {
    await local.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
}, 90_000);
