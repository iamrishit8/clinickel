/** Reads and writes of sign-in: codes, devices, sessions, PINs and second factors. */
import { and, asc, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import {
  clinics,
  devicePeople,
  devices,
  memberships,
  otpChallenges,
  pins,
  secondFactors,
  sessions,
  users,
} from './schema/index.ts';

/** One place a number may sign in to. */
export interface SignInMembership {
  clinicId: string;
  clinicName: string;
  membershipId: string;
  fullName: string;
}

/**
 * The active memberships of a number, across clinics. Inside `withPhone` only.
 * Show them to nobody until the number is proved.
 */
export async function membershipsForPhone(
  tx: TenantTx,
  phone: string,
): Promise<SignInMembership[]> {
  const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.phone, phone));
  if (!user) return [];
  await tx.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
  return tx
    .select({
      clinicId: memberships.clinicId,
      clinicName: clinics.name,
      membershipId: memberships.id,
      fullName: memberships.fullName,
    })
    .from(memberships)
    .innerJoin(clinics, eq(clinics.id, memberships.clinicId))
    .where(and(eq(memberships.userId, user.id), eq(memberships.active, true)))
    .orderBy(asc(clinics.name), asc(memberships.clinicId));
}

/** Holds back other requests for this number until the transaction ends. */
export async function lockPhone(tx: TenantTx, phone: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${phone}, 1))`);
}

export async function dropOldChallenges(tx: TenantTx, before: Date): Promise<void> {
  await tx.delete(otpChallenges).where(lt(otpChallenges.createdAt, before));
}

/** Newest first. */
export const listChallenges = (tx: TenantTx) =>
  tx.select().from(otpChallenges).orderBy(desc(otpChallenges.createdAt), desc(otpChallenges.id));

export async function insertChallenge(tx: TenantTx, row: typeof otpChallenges.$inferInsert) {
  await tx.insert(otpChallenges).values(row);
}

export async function updateChallenge(
  tx: TenantTx,
  id: string,
  change: { attempts?: number; consumedAt?: Date },
) {
  await tx.update(otpChallenges).set(change).where(eq(otpChallenges.id, id));
}

export type Device = typeof devices.$inferSelect;

export async function findDevice(tx: TenantTx, secretHash: string): Promise<Device | undefined> {
  const [device] = await tx.select().from(devices).where(eq(devices.secretHash, secretHash));
  return device;
}

export async function findDeviceById(tx: TenantTx, id: string): Promise<Device | undefined> {
  const [device] = await tx.select().from(devices).where(eq(devices.id, id));
  return device;
}

export const listDeviceRows = (tx: TenantTx) =>
  tx
    .select()
    .from(devices)
    .where(isNull(devices.revokedAt))
    .orderBy(desc(devices.lastSeenAt), asc(devices.id));

export async function insertDevice(tx: TenantTx, row: typeof devices.$inferInsert) {
  await tx.insert(devices).values(row);
}

export async function updateDevice(
  tx: TenantTx,
  id: string,
  change: { lastSeenAt?: Date; revokedAt?: Date | null; name?: string },
) {
  await tx.update(devices).set(change).where(eq(devices.id, id));
}

export async function rememberPerson(tx: TenantTx, row: typeof devicePeople.$inferInsert) {
  await tx
    .insert(devicePeople)
    .values(row)
    .onConflictDoUpdate({
      target: [devicePeople.clinicId, devicePeople.deviceId, devicePeople.membershipId],
      set: { verifiedAt: row.verifiedAt },
    });
}

/** Who may return to this device with a PIN: proved their number since `since` and has one. */
export const listDevicePeople = (tx: TenantTx, deviceId: string, since: Date) =>
  tx
    .select({
      clinicId: memberships.clinicId,
      clinicName: clinics.name,
      membershipId: memberships.id,
      fullName: memberships.fullName,
    })
    .from(devicePeople)
    .innerJoin(memberships, eq(memberships.id, devicePeople.membershipId))
    .innerJoin(clinics, eq(clinics.id, devicePeople.clinicId))
    .innerJoin(pins, eq(pins.membershipId, devicePeople.membershipId))
    .where(
      and(
        eq(devicePeople.deviceId, deviceId),
        gt(devicePeople.verifiedAt, since),
        eq(memberships.active, true),
      ),
    )
    .orderBy(asc(memberships.fullName), asc(memberships.id));

export async function forgetPerson(tx: TenantTx, deviceId: string, membershipId: string) {
  await tx
    .delete(devicePeople)
    .where(and(eq(devicePeople.deviceId, deviceId), eq(devicePeople.membershipId, membershipId)));
}

export async function forgetDevicePeople(tx: TenantTx, deviceId: string) {
  await tx.delete(devicePeople).where(eq(devicePeople.deviceId, deviceId));
}

export async function forgetMemberEverywhere(tx: TenantTx, membershipId: string) {
  await tx.delete(devicePeople).where(eq(devicePeople.membershipId, membershipId));
}

export type Session = typeof sessions.$inferSelect;

export async function insertSession(tx: TenantTx, row: typeof sessions.$inferInsert) {
  await tx.insert(sessions).values(row);
}

export async function findSession(tx: TenantTx, tokenHash: string): Promise<Session | undefined> {
  const [session] = await tx.select().from(sessions).where(eq(sessions.tokenHash, tokenHash));
  return session;
}

export async function updateSession(
  tx: TenantTx,
  id: string,
  change: { lastUsedAt?: Date; secondFactorAt?: Date | null; endedAt?: Date },
) {
  await tx.update(sessions).set(change).where(eq(sessions.id, id));
}

/** Ends the open sessions of a device or of a person. */
export async function endSessions(
  tx: TenantTx,
  whose: { deviceId: string } | { membershipId: string },
  at: Date,
): Promise<void> {
  await tx
    .update(sessions)
    .set({ endedAt: at })
    .where(
      and(
        'deviceId' in whose
          ? eq(sessions.deviceId, whose.deviceId)
          : eq(sessions.membershipId, whose.membershipId),
        isNull(sessions.endedAt),
      ),
    );
}

/** The person's PIN, locked so that guesses are counted one at a time. */
export async function lockPin(tx: TenantTx, membershipId: string) {
  const [pin] = await tx
    .select()
    .from(pins)
    .where(eq(pins.membershipId, membershipId))
    .for('update');
  return pin;
}

export async function savePin(
  tx: TenantTx,
  row: { clinicId: string; membershipId: string; hash: string },
) {
  await tx
    .insert(pins)
    .values(row)
    .onConflictDoUpdate({
      target: [pins.clinicId, pins.membershipId],
      set: { hash: row.hash, failedAttempts: 0 },
    });
}

export async function countPinFailures(tx: TenantTx, membershipId: string, failedAttempts: number) {
  await tx.update(pins).set({ failedAttempts }).where(eq(pins.membershipId, membershipId));
}

export async function lockSecondFactor(tx: TenantTx, membershipId: string) {
  const [factor] = await tx
    .select()
    .from(secondFactors)
    .where(eq(secondFactors.membershipId, membershipId))
    .for('update');
  return factor;
}

export async function saveSecondFactor(
  tx: TenantTx,
  row: { clinicId: string; membershipId: string; secret: string },
) {
  await tx
    .insert(secondFactors)
    .values(row)
    .onConflictDoUpdate({
      target: [secondFactors.clinicId, secondFactors.membershipId],
      set: { secret: row.secret, confirmedAt: null, lastStep: null },
    });
}

export async function updateSecondFactor(
  tx: TenantTx,
  membershipId: string,
  change: {
    confirmedAt?: Date;
    lastStep?: number;
    failedAttempts?: number;
    lockedUntil?: Date | null;
  },
) {
  await tx.update(secondFactors).set(change).where(eq(secondFactors.membershipId, membershipId));
}

export async function deleteSecondFactor(tx: TenantTx, membershipId: string) {
  await tx.delete(secondFactors).where(eq(secondFactors.membershipId, membershipId));
}
