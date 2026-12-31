/** Reads and writes of a clinic's own setup. All run inside a tenant transaction. */
import { asc, eq } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { doctorProfiles, letterheads, openingPeriods } from './schema/index.ts';

export async function listOpeningPeriods(tx: TenantTx) {
  const { branchId, day, opens, closes } = openingPeriods;
  return tx
    .select({ branchId, day, opens, closes })
    .from(openingPeriods)
    .orderBy(asc(branchId), asc(day), asc(opens));
}

/** A branch's week is replaced as a whole. */
export async function replaceOpeningPeriods(
  tx: TenantTx,
  clinicId: string,
  branchId: string,
  periods: readonly { day: number; opens: string; closes: string }[],
): Promise<void> {
  await tx.delete(openingPeriods).where(eq(openingPeriods.branchId, branchId));
  if (periods.length === 0) return;
  await tx
    .insert(openingPeriods)
    .values(periods.map((period) => ({ ...period, clinicId, branchId })));
}

export async function listDoctorProfiles(tx: TenantTx) {
  const columns = doctorProfiles;
  return tx
    .select({
      staffId: columns.membershipId,
      qualifications: columns.qualifications,
      consultationFeePaise: columns.consultationFeePaise,
      followUpFeePaise: columns.followUpFeePaise,
      followUpDays: columns.followUpDays,
    })
    .from(doctorProfiles);
}

export async function saveDoctorProfile(
  tx: TenantTx,
  values: typeof doctorProfiles.$inferInsert,
): Promise<void> {
  await tx
    .insert(doctorProfiles)
    .values(values)
    .onConflictDoUpdate({
      target: [doctorProfiles.clinicId, doctorProfiles.membershipId],
      set: { ...values, updatedAt: new Date() },
    });
}

export async function findLetterhead(tx: TenantTx) {
  const { tagline, footer, logo } = letterheads;
  const [found] = await tx.select({ tagline, footer, logo }).from(letterheads);
  return found;
}

export async function saveLetterhead(
  tx: TenantTx,
  values: typeof letterheads.$inferInsert,
): Promise<void> {
  await tx
    .insert(letterheads)
    .values(values)
    .onConflictDoUpdate({
      target: letterheads.clinicId,
      set: { ...values, updatedAt: new Date() },
    });
}
