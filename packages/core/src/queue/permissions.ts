import type { Permission } from '../permissions.ts';

/** The queue names the people waiting. */
const desk = ['owner', 'doctor', 'receptionist'] as const;

export const QUEUE_PERMISSIONS = {
  list: { action: 'queue.list', roles: desk },
  checkIn: { action: 'queue.check_in', roles: desk },
  move: { action: 'queue.move', roles: desk },
  prioritise: { action: 'queue.prioritise', roles: desk },
} satisfies Record<string, Permission>;
