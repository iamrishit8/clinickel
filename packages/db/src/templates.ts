/** A doctor's templates, and what they have prescribed lately. */
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { patients, prescriptions, prescriptionTemplates } from './schema/index.ts';

export type TemplateRow = typeof prescriptionTemplates.$inferSelect;

/** Those still offered to their writer, in the order of their names. */
export const templatesOf = (tx: TenantTx, membershipId: string) =>
  tx
    .select()
    .from(prescriptionTemplates)
    .where(
      and(
        eq(prescriptionTemplates.membershipId, membershipId),
        isNull(prescriptionTemplates.removedAt),
      ),
    )
    .orderBy(asc(prescriptionTemplates.name), asc(prescriptionTemplates.id));

export async function insertTemplate(tx: TenantTx, row: typeof prescriptionTemplates.$inferInsert) {
  await tx.insert(prescriptionTemplates).values(row);
}

export async function markTemplateRemoved(tx: TenantTx, id: string, at: Date) {
  await tx
    .update(prescriptionTemplates)
    .set({ removedAt: at, updatedAt: at })
    .where(eq(prescriptionTemplates.id, id));
}

/** The writer's latest prescriptions, and when each patient was born. */
export const recentlyWrittenBy = (tx: TenantTx, membershipId: string, most: number) =>
  tx
    .select({
      date: prescriptions.date,
      items: prescriptions.items,
      dateOfBirth: patients.dateOfBirth,
    })
    .from(prescriptions)
    .innerJoin(
      patients,
      and(eq(patients.clinicId, prescriptions.clinicId), eq(patients.id, prescriptions.patientId)),
    )
    .where(eq(prescriptions.membershipId, membershipId))
    .orderBy(desc(prescriptions.date), desc(prescriptions.updatedAt), desc(prescriptions.id))
    .limit(most);
