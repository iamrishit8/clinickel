import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { claimEvents, claimReleases, claims, insurancePolicies } from './schema/index.ts';

export type PolicyRow = typeof insurancePolicies.$inferSelect;
export type ClaimRow = typeof claims.$inferSelect;
export type ClaimEventRow = typeof claimEvents.$inferSelect;
export type ClaimReleaseRow = typeof claimReleases.$inferSelect;

/** Every policy of the person (`patientGroup`), oldest first. */
export const policiesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(insurancePolicies)
    .where(inArray(insurancePolicies.patientId, patientIds))
    .orderBy(asc(insurancePolicies.createdAt), asc(insurancePolicies.id));

export async function addPolicy(tx: TenantTx, row: typeof insurancePolicies.$inferInsert) {
  const [added] = await tx
    .insert(insurancePolicies)
    .values(row)
    .returning({ id: insurancePolicies.id });
  if (!added) throw new Error('The policy was not saved');
  return added.id;
}

export async function changePolicy(
  tx: TenantTx,
  policyId: string,
  changes: Partial<typeof insurancePolicies.$inferInsert>,
) {
  await tx.update(insurancePolicies).set(changes).where(eq(insurancePolicies.id, policyId));
}

/** Every claim of the person (`patientGroup`), latest first. */
export const claimsFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(claims)
    .where(inArray(claims.patientId, patientIds))
    .orderBy(desc(claims.preparedAt), desc(claims.id));

export const listClaims = (tx: TenantTx) =>
  tx.select().from(claims).orderBy(desc(claims.preparedAt), desc(claims.id));

export async function claimById(tx: TenantTx, claimId: string) {
  const [row] = await tx.select().from(claims).where(eq(claims.id, claimId));
  return row;
}

export async function addClaim(tx: TenantTx, row: typeof claims.$inferInsert) {
  const [added] = await tx.insert(claims).values(row).returning({ id: claims.id });
  if (!added) throw new Error('The claim was not saved');
  return added.id;
}

/** Earliest first, so the last of a claim's is where it stands. */
export const claimEventsFor = (tx: TenantTx, claimIds: string[]) =>
  tx
    .select()
    .from(claimEvents)
    .where(inArray(claimEvents.claimId, claimIds))
    .orderBy(asc(claimEvents.at), asc(claimEvents.id));

export async function addClaimEvent(tx: TenantTx, row: typeof claimEvents.$inferInsert) {
  await tx.insert(claimEvents).values(row);
}

/** Earliest first, so the last of a claim's is what stands. */
export const claimReleasesFor = (tx: TenantTx, claimIds: string[]) =>
  tx
    .select()
    .from(claimReleases)
    .where(inArray(claimReleases.claimId, claimIds))
    .orderBy(asc(claimReleases.releasedAt), asc(claimReleases.id));

export async function addClaimRelease(tx: TenantTx, row: typeof claimReleases.$inferInsert) {
  await tx.insert(claimReleases).values(row);
}
