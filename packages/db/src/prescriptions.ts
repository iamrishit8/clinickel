/** Prescriptions. */
import { asc, desc, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { prescriptions, signedPrescriptions } from './schema/index.ts';

export type PrescriptionRow = typeof prescriptions.$inferSelect;

/** Every prescription of the person (`patientGroup`), latest date first. */
export const prescriptionsFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(prescriptions)
    .where(inArray(prescriptions.patientId, patientIds))
    .orderBy(desc(prescriptions.date), asc(prescriptions.createdAt), asc(prescriptions.id));

export async function savePrescriptionRow(tx: TenantTx, row: typeof prescriptions.$inferInsert) {
  await tx
    .insert(prescriptions)
    .values(row)
    .onConflictDoUpdate({
      target: [
        prescriptions.clinicId,
        prescriptions.patientId,
        prescriptions.membershipId,
        prescriptions.date,
      ],
      set: {
        items: row.items,
        advice: row.advice,
        overrides: row.overrides ?? null,
        updatedAt: new Date(),
      },
    });
}

export type SignedPrescriptionRow = typeof signedPrescriptions.$inferSelect;

/** Every signed version of the person (`patientGroup`). */
export const signedFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(signedPrescriptions)
    .where(inArray(signedPrescriptions.patientId, patientIds))
    .orderBy(desc(signedPrescriptions.signedAt), desc(signedPrescriptions.id));

export async function addSignedPrescription(
  tx: TenantTx,
  row: typeof signedPrescriptions.$inferInsert,
) {
  const [added] = await tx.insert(signedPrescriptions).values(row).returning({
    id: signedPrescriptions.id,
  });
  if (!added) throw new Error('The signed prescription was not saved');
  return added.id;
}
