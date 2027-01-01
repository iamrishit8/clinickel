import type { Permission } from '../permissions.ts';

/**
 * The public pages, which nobody signs in to. The server does these for whoever holds a link, or
 * has proved their number, so no staff role is named.
 */
export const VISIT_PERMISSIONS = {
  view: { action: 'visit.read', roles: [], system: true },
  book: { action: 'visit.book', roles: [], system: true },
} satisfies Record<string, Permission>;
