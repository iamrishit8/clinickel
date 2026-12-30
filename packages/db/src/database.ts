import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { startJobs, type Jobs } from './jobs.ts';
import * as schema from './schema/index.ts';

type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type TenantTx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface Database {
  /**
   * The only way to reach clinic data: one transaction that can see and write
   * the rows of this clinic and no other. The ID must come from the signed-in
   * session, never straight from a request.
   */
  withTenant<T>(clinicId: string, work: (tx: TenantTx) => Promise<T>): Promise<T>;
  /** Background work, queued from inside a tenant transaction. */
  jobs: Jobs;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function tenantDatabase(db: Db, jobs: Jobs, close: () => Promise<void>): Database {
  return {
    jobs,
    withTenant: (clinicId, work) =>
      db.transaction(async (tx) => {
        // Local to the transaction, so it cannot leak to the next user of the connection.
        await tx.execute(sql`select set_config('app.clinic_id', ${clinicId}, true)`);
        return work(tx);
      }),
    ping: async () => {
      await db.execute(sql`select 1`);
    },
    close: async () => {
      // Jobs first: a running one still needs the database.
      await jobs.stop();
      await close();
    },
  };
}

/** A role that skips row-level security would show every clinic's data to everyone. */
export class UnsafeRoleError extends Error {
  override readonly name = 'UnsafeRoleError';

  constructor() {
    super('The database user must not be a superuser or have BYPASSRLS.');
  }
}

export interface ConnectOptions {
  /** An idle connection dropped. The pool replaces it; report it and carry on. */
  onError: (error: Error) => void;
}

export async function connectDatabase(url: string, options: ConnectOptions): Promise<Database> {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 5000 });
  pool.on('error', options.onError);
  let jobs: Jobs;
  try {
    const { rows } = await pool.query<{ unsafe: boolean }>(
      'select rolsuper or rolbypassrls as unsafe from pg_roles where rolname = current_user',
    );
    if (rows[0]?.unsafe !== false) throw new UnsafeRoleError();
    jobs = await startJobs({ connectionString: url, max: 4 }, options);
  } catch (error) {
    await pool.end();
    throw error;
  }
  return tenantDatabase(drizzle(pool, { schema }), jobs, () => pool.end());
}
