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
  /**
   * For signing in, before there is a clinic: sees the codes of this number and
   * who it is, and no clinic's data. The number is not proved yet, so nothing
   * learnt here may be returned until it is.
   */
  withPhone<T>(phone: string, work: (tx: TenantTx) => Promise<T>): Promise<T>;
  /** Background work, queued from inside a tenant transaction. */
  jobs: Jobs;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function tenantDatabase(db: Db, jobs: Jobs, close: () => Promise<void>): Database {
  /** A transaction that sees the rows the policies give to this one setting. */
  const scoped = <T>(setting: string, value: string, work: (tx: TenantTx) => Promise<T>) =>
    db.transaction(async (tx) => {
      // Local to the transaction, so it cannot leak to the next user of the connection.
      await tx.execute(sql`select set_config(${setting}, ${value}, true)`);
      return work(tx);
    });
  return {
    jobs,
    withTenant: (clinicId, work) => scoped('app.clinic_id', clinicId, work),
    withPhone: (phone, work) => scoped('app.sign_in_phone', phone, work),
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
  /** A connection dropped. The pool replaces it; report it and carry on. */
  onError: (error: Error) => void;
}

export async function connectDatabase(url: string, options: ConnectOptions): Promise<Database> {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 5000 });
  // On each connection, not only the pool: the pool stops listening to one while it is in use, and
  // losing it then, part way through a write, would end the process.
  pool.on('connect', (client) => client.on('error', options.onError));
  // Said already, by the line above.
  pool.on('error', () => {});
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
