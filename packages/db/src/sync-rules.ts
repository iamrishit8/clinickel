/**
 * Puts right what two sides each did correctly but which is wrong together: merges that point at
 * each other, and opening hours that overlap. Run while applying, so the change log is told by
 * the caller.
 */
import {
  IDENTITY_PERMISSIONS,
  mergeLoopBreaks,
  overlappingPeriods,
  PATIENT_PERMISSIONS,
} from '@clinickel/core';
import { eq, isNotNull, sql } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import type { NewAuditEntry } from './records.ts';
import { openingPeriods, patients } from './schema/index.ts';

export interface Relog {
  table: string;
  key: Record<string, string | number>;
  deleted: boolean;
  /** Logged as later than this; otherwise as now. */
  after?: string;
}

interface Repairs {
  audit: NewAuditEntry[];
  relogs: Relog[];
}

async function breakMergeLoops(tx: TenantTx, clinicId: string, { audit, relogs }: Repairs) {
  const merged = await tx
    .select({ id: patients.id, into: patients.mergedIntoId, at: patients.mergedAt })
    .from(patients)
    .where(isNotNull(patients.mergedIntoId));
  const links = merged.map(({ id, into, at }) => ({
    id,
    into: into ?? '',
    at: at?.toISOString() ?? '',
  }));
  for (const id of mergeLoopBreaks(links)) {
    // With applying off, the field times are stamped as for any change made here.
    await tx.execute(sql`select set_config('app.sync_applying', 'off', true)`);
    await tx
      .update(patients)
      .set({ mergedIntoId: null, mergedAt: null })
      .where(eq(patients.id, id));
    await tx.execute(sql`select set_config('app.sync_applying', 'on', true)`);
    audit.push({
      clinicId,
      actorKind: 'system',
      action: PATIENT_PERMISSIONS.unmerge.action,
      entityType: 'patient',
      entityId: id,
      before: { mergedInto: links.find((link) => link.id === id)?.into ?? null },
      after: { mergedInto: null },
    });
    relogs.push({ table: 'patients', key: { id }, deleted: false });
  }
}

async function dropOverlappingHours(tx: TenantTx, clinicId: string, { audit, relogs }: Repairs) {
  const found = (await tx.execute(sql`
    select o.id, o.branch_id as "branchId", o.day, o.opens, o.closes,
      to_jsonb(s.changed_at) #>> '{}' as "changedAt"
    from opening_periods o
    join sync_changes s on s.table_name = 'opening_periods' and s.row_key = jsonb_build_object(
      'clinic_id', o.clinic_id, 'branch_id', o.branch_id, 'day', o.day, 'opens', o.opens)
  `)) as unknown as {
    rows: {
      id: string;
      branchId: string;
      day: number;
      opens: string;
      closes: string;
      changedAt: string;
    }[];
  };
  const dropped = overlappingPeriods(found.rows);
  for (const { id, branchId, day, opens } of dropped) {
    await tx.delete(openingPeriods).where(eq(openingPeriods.id, id));
    relogs.push({
      table: 'opening_periods',
      key: { clinic_id: clinicId, branch_id: branchId, day, opens },
      deleted: true,
    });
  }
  for (const branchId of new Set(dropped.map((period) => period.branchId))) {
    const describe = (list: typeof dropped) =>
      list.map(({ day, opens, closes }) => `${day} ${opens}-${closes}`).sort();
    const all = found.rows.filter((period) => period.branchId === branchId);
    audit.push({
      clinicId,
      actorKind: 'system',
      action: IDENTITY_PERMISSIONS.setHours.action,
      entityType: 'opening_hours',
      entityId: branchId,
      before: { periods: describe(all) },
      after: { periods: describe(all.filter((period) => !dropped.includes(period))) },
    });
  }
}

export async function settle(tx: TenantTx, clinicId: string): Promise<Repairs> {
  const repairs: Repairs = { audit: [], relogs: [] };
  await breakMergeLoops(tx, clinicId, repairs);
  await dropOverlappingHours(tx, clinicId, repairs);
  return repairs;
}
