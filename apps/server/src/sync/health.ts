/** The owner's look at the hub. Run through `query`. It shows no patient record. */
import type { HubHealth } from '@clinickel/contracts';
import { SYNC_PERMISSIONS as may } from '@clinickel/core';
import { syncStanding } from '@clinickel/db';
import { z } from 'zod';
import pkg from '../../package.json' with { type: 'json' };
import { describeMachine, type HubMachine } from '../hub/machine.ts';
import { defineQuery } from '../pipeline/command.ts';

/** `machine` is absent in the cloud. */
export const readHealth = (machine: HubMachine | undefined) =>
  defineQuery({
    permission: may.readHealth,
    input: z.strictObject({}),
    async run({ tx }) {
      const { lastSyncedAt, clockAheadMs, unsent, heldCount, held } = await syncStanding(tx);
      const found = machine && (await describeMachine(machine, pkg.version));
      const result: HubHealth = {
        server: machine ? 'hub' : 'cloud',
        checkedAt: new Date().toISOString(),
        version: found?.version ?? pkg.version,
        held: {
          count: heldCount,
          changes: held.map((one) => ({ ...one, heldAt: one.heldAt.toISOString() })),
        },
        machine: found
          ? {
              ...found.machine,
              sync: {
                on: machine.syncs,
                lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
                unsent,
                clockAheadMs,
              },
            }
          : null,
      };
      return { result, viewed: [] };
    },
  });
