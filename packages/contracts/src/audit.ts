/** The audit log as it is read: filters going in, pages and a chain check coming out. */
import { z } from 'zod';

/** Every filter is optional. Values arrive as text from the address of the request. */
export const auditFilterInput = z.strictObject({
  actorId: z.uuid().optional(),
  entityType: z
    .string()
    .regex(/^[a-z_]{1,50}$/)
    .optional(),
  entityId: z.uuid().optional(),
  kind: z.enum(['changes', 'views']).optional(),
  /** Days in India, both included. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /** Only entries older than this number: the next page. */
  before: z.coerce.number().int().positive().optional(),
});
export type AuditFilter = z.input<typeof auditFilterInput>;

export interface AuditEntry {
  seq: number;
  occurredAt: string;
  actorKind: 'staff' | 'system';
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string;
  entityName: string | null;
  before: unknown;
  after: unknown;
  /** Values were recorded, but the reader's roles may not see them. */
  hidden: boolean;
}

export interface AuditPage {
  entries: AuditEntry[];
  /** `before` for the next page, or null at the oldest entry. */
  next: number | null;
  /** Everyone who can be filtered by. */
  people: { id: string; name: string }[];
  /** Names for the IDs of branches, people and devices that appear among the values. */
  names: Record<string, string>;
}

export interface AuditCheck {
  checkedAt: string;
  entries: number;
  /** Numbers of altered entries and of those beside a missing one. */
  broken: number[];
}
