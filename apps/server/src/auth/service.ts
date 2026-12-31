/**
 * Signing in. A code by text proves a phone number and registers the device; a
 * PIN switches between people who have done that there; an authenticator code
 * unlocks what only an owner may do. Every change is audited where it is made.
 */
import type { Sms } from '@clinickel/adapters';
import type {
  DevicePerson,
  Identity,
  PinSignInResult,
  RequestCodeResult,
  SecondFactorResult,
  SecondFactorSetup,
  SecondFactorState,
  SessionState,
  SetPinResult,
  VerifyCodeResult,
} from '@clinickel/contracts';
import {
  ACCESS_LIMITS,
  AppError,
  isSecondFactorFresh,
  isSessionLive,
  isWeakPin,
  mayRequestCode,
  newId,
  usableRoles,
  type Actor,
} from '@clinickel/core';
import {
  appendAudit,
  countPinFailures,
  dropOldChallenges,
  endSessions,
  findClinic,
  findDevice,
  findDeviceById,
  findMembership,
  findSession,
  forgetPerson,
  insertChallenge,
  insertDevice,
  insertSession,
  listChallenges,
  listDevicePeople,
  lockPhone,
  lockPin,
  lockSecondFactor,
  membershipsForPhone,
  rememberPerson,
  savePin,
  saveSecondFactor,
  updateChallenge,
  updateDevice,
  updateSecondFactor,
  updateSession,
  type Database,
  type Membership,
  type Session,
  type TenantTx,
} from '@clinickel/db';
import type { Logger } from '../logger.ts';
import { describeError } from '../redact.ts';
import { hashPin, newCode, newToken, pinMatches, sameText, sha256 } from './secrets.ts';
import { matchTotp, newTotpSecret, totpUri } from './totp.ts';

export interface AuthDependencies {
  database: Database;
  sms: Sms;
  logger: Logger;
  now?: () => Date;
}

/** What the browser keeps: a secret of its own, and the clinics it is registered in. */
export interface DeviceKey {
  secret: string;
  clinicIds: string[];
}

export interface SignedIn {
  token: string;
  device: DeviceKey;
}

export interface Current {
  actor: Actor & { kind: 'staff' };
  identity: Identity;
  session: Session;
}

const HOUR_MS = 3_600_000;
const MAX_CLINICS_PER_DEVICE = 5;
const SEEN_EVERY_MS = 60_000;

const codeHash = (phone: string, code: string) => sha256(`${phone}:${code}`);

function audit(
  tx: TenantTx,
  clinicId: string,
  staffId: string,
  action: string,
  entity: [type: string, id: string],
  after?: Record<string, string>,
) {
  return appendAudit(tx, [
    {
      clinicId,
      actorKind: 'staff',
      actorId: staffId,
      action,
      entityType: entity[0],
      entityId: entity[1],
      after: after ?? null,
    },
  ]);
}

export function createAuth({ database, sms, logger, now = () => new Date() }: AuthDependencies) {
  async function identify(
    tx: TenantTx,
    member: Membership,
    session: Pick<Session, 'clinicId' | 'deviceId' | 'method' | 'secondFactorAt'>,
  ): Promise<Identity> {
    let secondFactor: SecondFactorState = 'not_needed';
    if (member.roles.includes('owner')) {
      if (isSecondFactorFresh(session.secondFactorAt, now())) secondFactor = 'done';
      else if ((await lockSecondFactor(tx, member.id))?.confirmedAt) secondFactor = 'enter';
      else secondFactor = session.method === 'otp' ? 'set_up' : 'sign_in_again';
    }
    const clinic = await findClinic(tx);
    return {
      clinicId: session.clinicId,
      clinicName: clinic?.name ?? '',
      staffId: member.id,
      fullName: member.fullName,
      roles: member.roles,
      secondFactor,
      method: session.method,
      deviceId: session.deviceId,
    };
  }

  /** Replaces whoever was signed in on this device: one person at a time. */
  async function startSession(
    tx: TenantTx,
    clinicId: string,
    member: Membership,
    deviceId: string,
    method: 'otp' | 'pin',
  ) {
    const at = now();
    const secret = newToken();
    const id = newId();
    await endSessions(tx, { deviceId }, at);
    const session = { clinicId, deviceId, method, secondFactorAt: null };
    await insertSession(tx, {
      ...session,
      id,
      membershipId: member.id,
      tokenHash: sha256(secret),
      startedAt: at,
      lastUsedAt: at,
    });
    await updateDevice(tx, deviceId, { lastSeenAt: at });
    const identity = await identify(tx, member, session);
    await audit(tx, clinicId, member.id, 'session.start', ['session', id], { method, deviceId });
    return { identity, token: `${clinicId}.${secret}` };
  }

  /**
   * The session a cookie names, if it may still be used. `inUse` is false when the app is only
   * asking who is signed in, which it does by itself and so must not hold off the idle limit.
   */
  async function current(token: string | undefined, inUse = true): Promise<Current | undefined> {
    const [clinicId, secret] = token?.split('.') ?? [];
    if (!clinicId || !secret || !/^[0-9a-f-]{36}$/.test(clinicId)) return undefined;
    return database.withTenant(clinicId, async (tx) => {
      const session = await findSession(tx, sha256(secret));
      const at = now();
      if (!session || !isSessionLive(session, at)) return undefined;
      const member = await findMembership(tx, session.membershipId);
      const device = await findDeviceById(tx, session.deviceId);
      if (!member?.active || !device || device.revokedAt) return undefined;
      // Not on every request: a write each time would be waste.
      if (inUse && at.getTime() - session.lastUsedAt.getTime() > SEEN_EVERY_MS) {
        await updateSession(tx, session.id, { lastUsedAt: at });
      }
      if (at.getTime() - device.lastSeenAt.getTime() > SEEN_EVERY_MS) {
        await updateDevice(tx, device.id, { lastSeenAt: at });
      }
      const identity = await identify(tx, member, session);
      const actor = {
        kind: 'staff' as const,
        clinicId,
        staffId: member.id,
        roles: usableRoles(member.roles, identity.secondFactor === 'done'),
      };
      return { actor, identity, session };
    });
  }

  async function people(device: DeviceKey | undefined): Promise<DevicePerson[]> {
    if (!device) return [];
    const found: DevicePerson[] = [];
    const since = new Date(now().getTime() - ACCESS_LIMITS.pinDeviceLastsMs);
    for (const clinicId of device.clinicIds) {
      await database.withTenant(clinicId, async (tx) => {
        const row = await findDevice(tx, sha256(device.secret));
        if (!row || row.revokedAt) return;
        for (const { membershipId, ...person } of await listDevicePeople(tx, row.id, since)) {
          found.push({ ...person, staffId: membershipId });
        }
      });
    }
    return found;
  }

  return {
    current,

    async state(token: string | undefined, device: DeviceKey | undefined): Promise<SessionState> {
      return {
        identity: (await current(token, false))?.identity ?? null,
        people: await people(device),
      };
    },

    /** Answers the same whether or not the number is anyone's. */
    async requestCode(phone: string): Promise<RequestCodeResult> {
      const code = newCode();
      const found = await database.withPhone(phone, async (tx) => {
        await lockPhone(tx, phone);
        const at = now();
        await dropOldChallenges(tx, new Date(at.getTime() - HOUR_MS));
        const earlier = await listChallenges(tx);
        if (
          !mayRequestCode(
            earlier.map((challenge) => challenge.createdAt),
            at,
          )
        ) {
          return undefined;
        }
        await insertChallenge(tx, {
          phone,
          codeHash: codeHash(phone, code),
          createdAt: at,
          expiresAt: new Date(at.getTime() + ACCESS_LIMITS.codeLastsMs),
        });
        return membershipsForPhone(tx, phone);
      });
      if (!found) return { status: 'wait' };
      // Only staff get a message, so that nobody can use us to text strangers.
      if (found.length > 0) {
        try {
          await sms.send({
            to: phone,
            text: `${code} is your Clinickel sign-in code. It works for 5 minutes. Do not share it.`,
          });
        } catch (error) {
          logger.warn('sign-in code not sent', describeError(error));
          return { status: 'not_sent' };
        }
      }
      return { status: 'sent' };
    },

    async verifyCode(
      input: { phone: string; code: string; clinicId?: string | undefined },
      device: DeviceKey | undefined,
      deviceName: string,
    ): Promise<{ result: VerifyCodeResult; signedIn?: SignedIn }> {
      const { phone, code, clinicId } = input;
      // A wrong guess is returned, not thrown, so that it is counted.
      const proved = await database.withPhone(phone, async (tx) => {
        await lockPhone(tx, phone);
        const [challenge] = await listChallenges(tx);
        const at = now();
        if (
          !challenge ||
          challenge.consumedAt ||
          challenge.expiresAt <= at ||
          challenge.attempts >= ACCESS_LIMITS.codeGuesses
        ) {
          return { status: 'expired' as const };
        }
        if (!sameText(challenge.codeHash, codeHash(phone, code))) {
          await updateChallenge(tx, challenge.id, { attempts: challenge.attempts + 1 });
          return { status: 'wrong_code' as const };
        }
        const found = await membershipsForPhone(tx, phone);
        const chosen = clinicId
          ? found.find((one) => one.clinicId === clinicId)
          : found.length === 1
            ? found[0]
            : undefined;
        if (!chosen && found.length > 1) {
          const clinics = found.map((one) => ({ clinicId: one.clinicId, name: one.clinicName }));
          return { status: 'choose_clinic' as const, clinics };
        }
        await updateChallenge(tx, challenge.id, { consumedAt: at });
        return chosen ? { status: 'proved' as const, chosen } : { status: 'expired' as const };
      });
      if (proved.status !== 'proved') return { result: proved };

      const { clinicId: clinic, membershipId } = proved.chosen;
      const secret = device?.secret ?? newToken();
      const started = await database.withTenant(clinic, async (tx) => {
        const member = await findMembership(tx, membershipId);
        if (!member?.active) throw new AppError('unauthenticated', 'Please sign in again.');
        const at = now();
        const known = await findDevice(tx, sha256(secret));
        const deviceId = known?.id ?? newId();
        if (!known) {
          await insertDevice(tx, {
            id: deviceId,
            clinicId: clinic,
            secretHash: sha256(secret),
            name: deviceName,
            lastSeenAt: at,
          });
        } else if (known.revokedAt) {
          await updateDevice(tx, deviceId, { revokedAt: null });
        }
        if (!known || known.revokedAt) {
          await audit(tx, clinic, membershipId, 'device.register', ['device', deviceId], {
            name: deviceName,
          });
        }
        await rememberPerson(tx, { clinicId: clinic, deviceId, membershipId, verifiedAt: at });
        // Proving the number again is how a locked PIN is opened.
        if (await lockPin(tx, membershipId)) await countPinFailures(tx, membershipId, 0);
        return startSession(tx, clinic, member, deviceId, 'otp');
      });
      const others = device?.clinicIds.filter((id) => id !== clinic) ?? [];
      return {
        result: { status: 'signed_in', identity: started.identity },
        signedIn: {
          token: started.token,
          device: { secret, clinicIds: [clinic, ...others].slice(0, MAX_CLINICS_PER_DEVICE) },
        },
      };
    },

    async signInWithPin(
      input: { clinicId: string; staffId: string; pin: string },
      device: DeviceKey | undefined,
    ): Promise<{ result: PinSignInResult; token?: string }> {
      const { clinicId, staffId, pin } = input;
      const unavailable = { result: { status: 'unavailable' as const } };
      if (!device?.clinicIds.includes(clinicId)) return unavailable;
      return database.withTenant(clinicId, async (tx) => {
        const row = await findDevice(tx, sha256(device.secret));
        if (!row || row.revokedAt) return unavailable;
        const since = new Date(now().getTime() - ACCESS_LIMITS.pinDeviceLastsMs);
        const listed = await listDevicePeople(tx, row.id, since);
        const member = listed.some((one) => one.membershipId === staffId)
          ? await findMembership(tx, staffId)
          : undefined;
        const stored = member && (await lockPin(tx, staffId));
        if (!member || !stored) return unavailable;
        if (stored.failedAttempts >= ACCESS_LIMITS.pinGuesses) {
          return { result: { status: 'locked' as const } };
        }
        if (!(await pinMatches(pin, stored.hash))) {
          const failures = stored.failedAttempts + 1;
          await countPinFailures(tx, staffId, failures);
          const locked = failures >= ACCESS_LIMITS.pinGuesses;
          if (locked) await audit(tx, clinicId, staffId, 'pin.lock', ['staff', staffId]);
          return { result: { status: locked ? ('locked' as const) : ('wrong_pin' as const) } };
        }
        await countPinFailures(tx, staffId, 0);
        const { identity, token } = await startSession(tx, clinicId, member, row.id, 'pin');
        return { result: { status: 'signed_in' as const, identity }, token };
      });
    },

    async setPin({ actor, session }: Current, pin: string): Promise<SetPinResult> {
      // Otherwise whoever knew the PIN could change it and keep the account.
      if (session.method !== 'otp') return { status: 'sign_in_again' };
      if (isWeakPin(pin)) return { status: 'too_simple' };
      const hash = await hashPin(pin);
      const { clinicId, staffId } = actor;
      await database.withTenant(clinicId, async (tx) => {
        await savePin(tx, { clinicId, membershipId: staffId, hash });
        await audit(tx, clinicId, staffId, 'pin.set', ['staff', staffId]);
      });
      return { status: 'saved' };
    },

    async setUpSecondFactor({ actor, identity }: Current): Promise<SecondFactorSetup> {
      if (identity.secondFactor !== 'set_up') {
        throw new AppError('forbidden', 'An authenticator cannot be added now.');
      }
      const { clinicId, staffId } = actor;
      const secret = newTotpSecret();
      await database.withTenant(clinicId, async (tx) => {
        await saveSecondFactor(tx, { clinicId, membershipId: staffId, secret });
        await audit(tx, clinicId, staffId, 'second_factor.set_up', ['staff', staffId]);
      });
      return { secret, uri: totpUri(secret, identity.fullName) };
    },

    async enterSecondFactor(
      { actor, identity, session }: Current,
      code: string,
    ): Promise<SecondFactorResult> {
      if (identity.secondFactor === 'not_needed') {
        throw new AppError('forbidden', 'Only an owner uses an authenticator.');
      }
      const { clinicId, staffId } = actor;
      return database.withTenant(clinicId, async (tx) => {
        const factor = await lockSecondFactor(tx, staffId);
        const at = now();
        // One not yet confirmed counts only for a session that could have added it.
        if (!factor || (!factor.confirmedAt && session.method !== 'otp')) {
          return { status: 'wrong_code' as const };
        }
        if (factor.lockedUntil && factor.lockedUntil > at) return { status: 'locked' as const };
        const step = matchTotp(factor.secret, code, at, factor.lastStep);
        if (step === undefined) {
          const failures = factor.failedAttempts + 1;
          const locked = failures >= ACCESS_LIMITS.secondFactorGuesses;
          await updateSecondFactor(tx, staffId, {
            failedAttempts: locked ? 0 : failures,
            lockedUntil: locked ? new Date(at.getTime() + ACCESS_LIMITS.secondFactorLockMs) : null,
          });
          if (locked) await audit(tx, clinicId, staffId, 'second_factor.lock', ['staff', staffId]);
          return { status: locked ? ('locked' as const) : ('wrong_code' as const) };
        }
        await updateSecondFactor(tx, staffId, {
          confirmedAt: factor.confirmedAt ?? at,
          lastStep: step,
          failedAttempts: 0,
          lockedUntil: null,
        });
        await updateSession(tx, session.id, { secondFactorAt: at });
        const action = factor.confirmedAt ? 'second_factor.enter' : 'second_factor.confirm';
        await audit(tx, clinicId, staffId, action, ['session', session.id]);
        return {
          status: 'done' as const,
          identity: { ...identity, secondFactor: 'done' as const },
        };
      });
    },

    async end({ actor, session }: Current, forget: boolean): Promise<void> {
      const { clinicId, staffId } = actor;
      await database.withTenant(clinicId, async (tx) => {
        await updateSession(tx, session.id, { endedAt: now() });
        if (forget) await forgetPerson(tx, session.deviceId, staffId);
        await audit(tx, clinicId, staffId, 'session.end', ['session', session.id]);
      });
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
