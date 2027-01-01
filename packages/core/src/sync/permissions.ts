import type { Permission } from '../permissions.ts';

/** Which hubs may copy the clinic's records to and from the cloud, and seeing how a hub is. */
export const SYNC_PERMISSIONS = {
  addHub: { action: 'hub.add', roles: ['owner'] },
  listHubs: { action: 'hub.list', roles: ['owner'] },
  readHealth: { action: 'hub_health.read', roles: ['owner'] },
  revokeHub: { action: 'hub.revoke', roles: ['owner'] },
} satisfies Record<string, Permission>;
