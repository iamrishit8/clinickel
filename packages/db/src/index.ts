/** Schema, migrations, tenant isolation and seed data. */
export {
  connectDatabase,
  UnsafeRoleError,
  type ConnectOptions,
  type Database,
  type TenantTx,
} from './database.ts';
export * from './access.ts';
export * from './audit.ts';
export * from './audit-sync.ts';
export {
  startLocalDatabase,
  stopLocalDatabase,
  LocalDatabaseError,
  type LocalDatabase,
  type LocalDatabaseOptions,
} from './embedded.ts';
export {
  findBranch,
  findClinic,
  findMembership,
  insertMembership,
  listBranches,
  listMemberships,
  lockClinic,
  updateMembership,
  userIdForPhone,
  type Membership,
  type NewMembership,
} from './identity.ts';
export type { Jobs, OutboxJob, ReadJob, SendJob } from './jobs.ts';
export * from './clinical.ts';
export * from './vitals.ts';
export * from './consent.ts';
export * from './patients.ts';
export * from './appointments.ts';
export * from './delay.ts';
export * from './medicines.ts';
export * from './prescriptions.ts';
export * from './templates.ts';
export * from './queue.ts';
export * from './schedule.ts';
export * from './setup.ts';
export * from './snapshot.ts';
export * from './sync.ts';
export { migrateDatabase, SCHEMA_VERSION } from './migrate.ts';
export {
  appendAudit,
  claimIdempotencyKey,
  findBrokenAuditEntries,
  insertOutboxEvent,
  lockPendingEvent,
  markEventProcessed,
  saveIdempotentResult,
  viewedSince,
  type IdempotencyClaim,
  type NewAuditEntry,
  type OutboxEvent,
} from './records.ts';
export * from './schema/index.ts';
export { DEMO_CLINIC_ID, DEMO_SEEDS, seedDemoClinic } from './seed/demo.ts';
export { runSeeds, seedContext, type Seed, type SeedContext } from './seed/framework.ts';
export { seedDemoActivity } from './seed/activity.ts';
export * from './certificates.ts';
export * from './billing.ts';
export * from './expenses.ts';
export * from './insurance.ts';
