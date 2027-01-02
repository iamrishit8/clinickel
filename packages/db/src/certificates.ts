import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { certificateCancellations, certificates } from './schema/index.ts';

export type CertificateRow = typeof certificates.$inferSelect;

/** Every certificate of the person (`patientGroup`), latest first. */
export const certificatesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(certificates)
    .where(inArray(certificates.patientId, patientIds))
    .orderBy(desc(certificates.issuedAt), desc(certificates.id));

export async function findCertificate(tx: TenantTx, by: { id: string } | { code: string }) {
  const [row] = await tx
    .select()
    .from(certificates)
    .where('id' in by ? eq(certificates.id, by.id) : eq(certificates.code, by.code));
  return row;
}

/** Earliest first: the first cancellation of a certificate is the one that counts. */
export const cancellationsOf = (tx: TenantTx, certificateIds: string[]) =>
  tx
    .select()
    .from(certificateCancellations)
    .where(inArray(certificateCancellations.certificateId, certificateIds))
    .orderBy(asc(certificateCancellations.cancelledAt), asc(certificateCancellations.id));

export async function addCertificate(tx: TenantTx, row: typeof certificates.$inferInsert) {
  const [added] = await tx.insert(certificates).values(row).returning({ id: certificates.id });
  if (!added) throw new Error('The certificate was not saved');
  return added.id;
}

export async function addCancellation(
  tx: TenantTx,
  row: typeof certificateCancellations.$inferInsert,
) {
  await tx.insert(certificateCancellations).values(row);
}
