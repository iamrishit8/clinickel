import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import journal from '../migrations/meta/_journal.json' with { type: 'json' };
import { installJobs } from './jobs.ts';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));

/** Servers sync only with one of the same version, so that no column is lost on the way. */
export const SCHEMA_VERSION = journal.entries.length;

// Any fixed number: it only has to be the same for every process migrating this database.
const LOCK_KEY = 7_420_001;

/** Applies pending migrations. Needs the owning (admin) user, not the application one. */
export async function migrateDatabase(adminUrl: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    // Held until the connection ends, so two servers starting together take turns.
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_DIR });
    await installJobs({ connectionString: adminUrl, max: 2 }, (statement) =>
      client.query(statement),
    );
  } finally {
    await client.end();
  }
}
