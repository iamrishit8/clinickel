/** Sign-in: codes sent by text, registered devices, sessions, PINs and second factors. */
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { clinics, tenantColumns } from './clinic.ts';
import { id } from './columns.ts';
import { memberships } from './identity.ts';
import { oneOf } from './sql.ts';

export const SESSION_METHODS = ['otp', 'pin'] as const;

const at = (name: string) => timestamp(name, { withTimezone: true });

/**
 * A code sent to a number, before any clinic is chosen. A transaction sees only
 * the rows of the number it is signing in (`Database.withPhone`).
 */
export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: id(),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    consumedAt: at('consumed_at'),
  },
  (table) => [index('otp_challenges_phone').on(table.phone, table.createdAt)],
);

const clinicId = () =>
  uuid('clinic_id')
    .notNull()
    .references(() => clinics.id);

const ofMembership = (name: string, clinic: AnyPgColumn, membership: AnyPgColumn) =>
  foreignKey({
    name,
    columns: [clinic, membership],
    foreignColumns: [memberships.clinicId, memberships.id],
  });

/** A browser someone has signed in on. It holds a secret; only its hash is kept. */
export const devices = pgTable(
  'devices',
  {
    ...tenantColumns(),
    secretHash: text('secret_hash').notNull(),
    name: text('name').notNull(),
    lastSeenAt: at('last_seen_at').notNull(),
    revokedAt: at('revoked_at'),
  },
  (table) => [
    unique('devices_clinic_id_id').on(table.clinicId, table.id),
    unique('devices_clinic_id_secret_hash').on(table.clinicId, table.secretHash),
  ],
);

/** Who has proved their number on a device, and so may return to it with a PIN. */
export const devicePeople = pgTable(
  'device_people',
  {
    clinicId: clinicId(),
    deviceId: uuid('device_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    verifiedAt: at('verified_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.deviceId, table.membershipId] }),
    foreignKey({
      name: 'device_people_device',
      columns: [table.clinicId, table.deviceId],
      foreignColumns: [devices.clinicId, devices.id],
    }),
    ofMembership('device_people_membership', table.clinicId, table.membershipId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    ...tenantColumns(),
    membershipId: uuid('membership_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    method: text('method', { enum: SESSION_METHODS }).notNull(),
    startedAt: at('started_at').notNull(),
    lastUsedAt: at('last_used_at').notNull(),
    /** When the second factor was last entered in this session. */
    secondFactorAt: at('second_factor_at'),
    endedAt: at('ended_at'),
  },
  (table) => [
    unique('sessions_clinic_id_token_hash').on(table.clinicId, table.tokenHash),
    index('sessions_membership').on(table.clinicId, table.membershipId),
    check('sessions_method', sql`${table.method} in (${oneOf(SESSION_METHODS)})`),
    foreignKey({
      name: 'sessions_device',
      columns: [table.clinicId, table.deviceId],
      foreignColumns: [devices.clinicId, devices.id],
    }),
    ofMembership('sessions_membership_fk', table.clinicId, table.membershipId),
  ],
);

export const pins = pgTable(
  'pins',
  {
    clinicId: clinicId(),
    membershipId: uuid('membership_id').notNull(),
    hash: text('hash').notNull(),
    failedAttempts: integer('failed_attempts').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.membershipId] }),
    ofMembership('pins_membership', table.clinicId, table.membershipId),
  ],
);

/** An authenticator app's secret (TOTP). Unconfirmed until one code from it has worked. */
export const secondFactors = pgTable(
  'second_factors',
  {
    clinicId: clinicId(),
    membershipId: uuid('membership_id').notNull(),
    secret: text('secret').notNull(),
    confirmedAt: at('confirmed_at'),
    /** The time step of the last code accepted, so that no code works twice. */
    lastStep: bigint('last_step', { mode: 'number' }),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: at('locked_until'),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.membershipId] }),
    ofMembership('second_factors_membership', table.clinicId, table.membershipId),
  ],
);
