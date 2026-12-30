/** Reads and writes of clinics and their people. All run inside a tenant transaction. */
import type { StaffRole } from '@clinickel/core';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { branches, clinics, membershipBranches, memberships, users } from './schema/index.ts';

/** A person as one clinic knows them, with the number they sign in by. */
export interface Membership {
  id: string;
  fullName: string;
  phone: string;
  roles: StaffRole[];
  registrationNumber: string | null;
  /** `all`, or the branch IDs, sorted. */
  branches: 'all' | string[];
  active: boolean;
}

export type NewMembership = Omit<Membership, 'active' | 'branches'> & {
  clinicId: string;
  branches?: Membership['branches'];
};

/**
 * The clinic, held until the transaction ends so that changes to its people and
 * branches happen one at a time. Rules such as "one owner remains" depend on it.
 */
export async function lockClinic(tx: TenantTx) {
  // Not `for update`, which would also block every new row that refers to the clinic.
  const [clinic] = await tx.select().from(clinics).for('no key update');
  return clinic;
}

export async function findClinic(tx: TenantTx) {
  const [clinic] = await tx.select().from(clinics);
  return clinic;
}

export const listBranches = (tx: TenantTx) =>
  tx.select().from(branches).orderBy(asc(branches.createdAt), asc(branches.id));

export async function findBranch(tx: TenantTx, branchId: string) {
  const [branch] = await tx.select().from(branches).where(eq(branches.id, branchId));
  return branch;
}

export async function userIdForPhone(tx: TenantTx, phone: string): Promise<string> {
  const result = (await tx.execute(
    sql`select app.user_id_for_phone(${phone}) as id`,
  )) as unknown as { rows: { id: string }[] };
  const id = result.rows[0]?.id;
  if (!id) throw new Error('No user for the phone number');
  return id;
}

async function selectMemberships(tx: TenantTx, membershipId?: string): Promise<Membership[]> {
  const rows = await tx
    .select({ member: memberships, phone: users.phone })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(membershipId ? eq(memberships.id, membershipId) : undefined)
    .orderBy(asc(memberships.fullName), asc(memberships.id));
  const links = await tx
    .select()
    .from(membershipBranches)
    .where(membershipId ? eq(membershipBranches.membershipId, membershipId) : undefined)
    .orderBy(asc(membershipBranches.branchId));
  return rows.map(({ member, phone }) => ({
    id: member.id,
    fullName: member.fullName,
    phone,
    roles: member.roles,
    registrationNumber: member.registrationNumber,
    branches: member.allBranches
      ? 'all'
      : links.filter((link) => link.membershipId === member.id).map((link) => link.branchId),
    active: member.active,
  }));
}

export const listMemberships = (tx: TenantTx) => selectMemberships(tx);

export async function findMembership(tx: TenantTx, membershipId: string) {
  const [member] = await selectMemberships(tx, membershipId);
  return member;
}

async function linkBranches(
  tx: TenantTx,
  clinicId: string,
  membershipId: string,
  chosen: Membership['branches'],
) {
  if (chosen === 'all' || chosen.length === 0) return;
  await tx
    .insert(membershipBranches)
    .values(chosen.map((branchId) => ({ clinicId, membershipId, branchId })));
}

export async function insertMembership(tx: TenantTx, member: NewMembership): Promise<void> {
  const { phone, branches: chosen = 'all', ...columns } = member;
  const userId = await userIdForPhone(tx, phone);
  await tx.insert(memberships).values({ ...columns, userId, allBranches: chosen === 'all' });
  await linkBranches(tx, member.clinicId, member.id, chosen);
}

/** Replaces the membership. A new phone number moves it to that number's user. */
export async function updateMembership(
  tx: TenantTx,
  clinicId: string,
  member: Membership,
): Promise<void> {
  const { id, phone, branches: chosen, ...columns } = member;
  const userId = await userIdForPhone(tx, phone);
  await tx
    .update(memberships)
    .set({ ...columns, userId, allBranches: chosen === 'all' })
    .where(eq(memberships.id, id));
  await tx
    .delete(membershipBranches)
    .where(and(eq(membershipBranches.clinicId, clinicId), eq(membershipBranches.membershipId, id)));
  await linkBranches(tx, clinicId, id, chosen);
}
