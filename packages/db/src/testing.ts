/** A real Postgres in memory, and other helpers for tests. */
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fromPglite } from 'pg-boss';
import { tenantDatabase, type Database } from './database.ts';
import { installJobs, startJobs } from './jobs.ts';
import { MIGRATIONS_DIR } from './migrate.ts';
import * as schema from './schema/index.ts';

export interface TestDatabase {
  /** Behaves like the application's database: restricted user, row-level security on. */
  database: Database;
  /** Runs SQL as the owner, which skips row-level security. For arranging and inspecting. */
  asOwner<Row>(query: string, params?: unknown[]): Promise<Row[]>;
  /** Rows the application sees outside `withTenant`. Should always be none. */
  countAsApplication(table: string): Promise<number>;
  /** The database's files as they are now: a backup to start another from. */
  dump(): Promise<Blob>;
}

/** A port nothing is listening on, for a test that starts a real server. */
export async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

/** With `from`, a copy of the database that was dumped. */
export async function createTestDatabase(from?: Blob): Promise<TestDatabase> {
  const client = new PGlite(from ? { loadDataDir: from } : {});
  const db = drizzle(client, { schema });
  const connection = { db: fromPglite(client), backend: 'pglite' as const };
  if (!from) {
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    await installJobs(connection, (statement) => client.exec(statement));
  }
  const restrict = () => client.exec('set role clinickel_app');
  await restrict();
  const jobs = await startJobs(connection, {
    maintain: false,
    onError: (error) => {
      throw error;
    },
  });
  return {
    database: tenantDatabase(db, jobs, () => client.close()),
    dump: () => client.dumpDataDir('none'),
    async countAsApplication(table) {
      const { rows } = await client.query<{ count: number }>(
        `select count(*)::int as count from "${table.replaceAll('"', '""')}"`,
      );
      return rows[0]?.count ?? 0;
    },
    async asOwner<Row>(query: string, params?: unknown[]) {
      // One connection: do not call this while a tenant transaction is open.
      await client.exec('reset role');
      try {
        return (await client.query<Row>(query, params)).rows;
      } finally {
        await restrict();
      }
    },
  };
}
