import type { Permission } from '../permissions.ts';

/** The queue names the people waiting. */
const desk = ['owner', 'doctor', 'receptionist'] as const;

export const QUEUE_PERMISSIONS = {
  list: { action: 'queue.list', roles: desk },
  checkIn: { action: 'queue.check_in', roles: desk },
  move: { action: 'queue.move', roles: desk },
  prioritise: { action: 'queue.prioritise', roles: desk },
} satisfies Record<string, Permission>;

/**
 * Waiting-room screens. The desk turns them on and off. Nobody is signed in to one: the server
 * reads its board for whatever holds its secret, so `view` names no staff role.
 */
export const SCREEN_PERMISSIONS = {
  list: { action: 'screen.list', roles: desk },
  add: { action: 'screen.add', roles: desk },
  remove: { action: 'screen.remove', roles: desk },
  view: { action: 'screen.read', roles: [], system: true },
} satisfies Record<string, Permission>;

/**
 * Late-doctor alerts. The desk and doctors send them; `deliver` is the server itself handing each
 * message to the message service.
 */
export const DELAY_PERMISSIONS = {
  list: { action: 'delay.list', roles: desk },
  tell: { action: 'delay.tell', roles: desk },
  deliver: { action: 'delay.deliver', roles: [], system: true },
} satisfies Record<string, Permission>;
