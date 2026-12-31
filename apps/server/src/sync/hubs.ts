/** The hubs an owner has let into the cloud. Run these through `execute` and `query`. */
import { addHubInput, revokeHubInput } from '@clinickel/contracts';
import { AppError, newId, SYNC_PERMISSIONS as may } from '@clinickel/core';
import { insertSyncHub, listSyncHubs, revokeSyncHub } from '@clinickel/db';
import { z } from 'zod';
import { defineCommand, defineQuery } from '../pipeline/command.ts';

export const readHubs = defineQuery({
  permission: may.listHubs,
  input: z.strictObject({}),
  async run({ tx }) {
    // No patient record is shown.
    return { result: { hubs: await listSyncHubs(tx) }, viewed: [] };
  },
});

export const addHub = defineCommand({
  permission: may.addHub,
  input: addHubInput,
  async run({ tx, actor, input: { name, keyHash } }) {
    const hubId = newId();
    await insertSyncHub(tx, { id: hubId, clinicId: actor.clinicId, name, keyHash });
    return {
      result: { hubId },
      audit: [{ entityType: 'hub', entityId: hubId, after: { name } }],
    };
  },
});

export const revokeHub = defineCommand({
  permission: may.revokeHub,
  input: revokeHubInput,
  async run({ tx, input: { hubId } }) {
    const hub = await revokeSyncHub(tx, hubId, new Date());
    if (!hub) throw new AppError('not_found', 'That hub was not found.');
    return {
      result: null,
      audit: [{ entityType: 'hub', entityId: hubId, before: { name: hub.name } }],
    };
  },
});
