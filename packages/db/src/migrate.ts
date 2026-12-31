import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

/** A copy of the migrations that ends after the first `count`. */
async function firstMigrations(count: number): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'clinickel-migrations-'));
  await cp(MIGRATIONS_DIR, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const full = JSON.parse(await readFile(path, 'utf8')) as typeof journal;
  await writeFile(path, JSON.stringify({ ...full, entries: full.entries.slice(0, count) }));
  return dir;
}

/**
 * Applies pending migrations. Needs the owning (admin) user, not the application one. `upTo`
 * stops after that many, for loading a backup made by an older version.
 */
export async function migrateDatabase(adminUrl: string, upTo = SCHEMA_VERSION): Promise<void> {
  const folder = upTo < SCHEMA_VERSION ? await firstMigrations(upTo) : MIGRATIONS_DIR;
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    // Held until the connection ends, so two servers starting together take turns.
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await migrate(drizzle(client), { migrationsFolder: folder });
    await installJobs({ connectionString: adminUrl, max: 2 }, (statement) =>
      client.query(statement),
    );
  } finally {
    await client.end();
    if (folder !== MIGRATIONS_DIR) await rm(folder, { recursive: true, force: true });
  }
}
