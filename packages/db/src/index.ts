/** Schema, migrations, tenant isolation and seed data. */
export {
  connectDatabase,
  UnsafeRoleError,
  type ConnectOptions,
  type Database,
  type TenantTx,
} from './database.ts';
export {
  startLocalDatabase,
  LocalDatabaseError,
  type LocalDatabase,
  type LocalDatabaseOptions,
} from './embedded.ts';
export type { Jobs, OutboxJob } from './jobs.ts';
export { migrateDatabase } from './migrate.ts';
export {
  appendAudit,
  claimIdempotencyKey,
  findBrokenAuditEntries,
  insertOutboxEvent,
  lockPendingEvent,
  markEventProcessed,
  saveIdempotentResult,
  type IdempotencyClaim,
  type NewAuditEntry,
  type OutboxEvent,
} from './records.ts';
export * from './schema/index.ts';
export { DEMO_CLINIC_ID, DEMO_SEEDS, seedDemoClinic } from './seed/demo.ts';
export { runSeeds, seedContext, type Seed, type SeedContext } from './seed/framework.ts';
