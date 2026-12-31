import type { Permission } from '../permissions.ts';

/** Which hubs may copy the clinic's records to and from the cloud. */
export const SYNC_PERMISSIONS = {
  addHub: { action: 'hub.add', roles: ['owner'] },
  listHubs: { action: 'hub.list', roles: ['owner'] },
  revokeHub: { action: 'hub.revoke', roles: ['owner'] },
} satisfies Record<string, Permission>;
