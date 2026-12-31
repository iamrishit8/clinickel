import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFile, chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { uptime } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { migrateDatabase } from './migrate.ts';

const ADMIN_USER = 'postgres';
const APP_USER = 'clinickel_app';
const DATABASE = 'clinickel';

export interface LocalDatabaseOptions {
  /** Holds the database files, its passwords and its log. Back this up, keep it private. */
  dataDir: string;
  port: number;
  /** Migrate only this far. Restore uses it to load a backup made by an older version. */
  schemaVersion?: number;
}

export interface LocalDatabase {
  /** Restricted user, for the application. */
  url: string;
  /** Owner, for migrations and maintenance. */
  adminUrl: string;
  stop(): Promise<void>;
}

export class LocalDatabaseError extends Error {
  override readonly name = 'LocalDatabaseError';
}

interface Binaries {
  initdb: string;
  pg_ctl: string;
}

async function binaries(): Promise<Binaries> {
  const system = process.platform === 'win32' ? 'windows' : process.platform;
  return (await import(`@embedded-postgres/${system}-${process.arch}`)) as Binaries;
}

function run(command: string, args: string[]): Promise<number | null> {
  return new Promise((done, fail) => {
    // Output is discarded: Postgres keeps its own log, and a pipe would be held open by it.
    const child = spawn(command, args, { stdio: 'ignore' });
    child.on('error', fail);
    child.on('exit', done);
  });
}

const exists = (path: string) =>
  readFile(path).then(
    () => true,
    () => false,
  );

interface Passwords {
  admin: string;
  app: string;
}

async function passwords(dataDir: string): Promise<Passwords> {
  const path = join(dataDir, 'database-passwords.json');
  if (await exists(path)) return JSON.parse(await readFile(path, 'utf8')) as Passwords;
  const fresh = () => randomBytes(24).toString('base64url');
  const created = { admin: fresh(), app: fresh() };
  // Renamed into place, so that a power cut cannot leave half a file.
  await writeFile(`${path}.new`, JSON.stringify(created), { mode: 0o600, flush: true });
  await rename(`${path}.new`, path);
  return created;
}

async function initialise(cluster: string, dataDir: string, password: string): Promise<void> {
  const { initdb } = await binaries();
  const passwordFile = join(dataDir, 'initdb-password');
  await writeFile(passwordFile, password, { mode: 0o600 });
  try {
    const code = await run(initdb, [
      `--pgdata=${cluster}`,
      `--username=${ADMIN_USER}`,
      `--pwfile=${passwordFile}`,
      '--auth=scram-sha-256',
      // The same text behaviour on every operating system, including Indian scripts.
      '--encoding=UTF8',
      '--locale=C',
      '--locale-provider=builtin',
      '--builtin-locale=C.UTF-8',
    ]);
    if (code !== 0) throw new LocalDatabaseError(`initdb failed with code ${code}`);
  } finally {
    await rm(passwordFile, { force: true });
  }
}

/** Built beside its final place: an interrupted initdb leaves a folder that looks complete. */
async function createCluster(cluster: string, dataDir: string, password: string): Promise<void> {
  const unfinished = `${cluster}.new`;
  await rm(unfinished, { recursive: true, force: true });
  await initialise(unfinished, dataDir, password);
  await rename(unfinished, cluster);
}

/**
 * A power cut leaves postmaster.pid behind, and after the restart its process
 * number may belong to another program. `pg_ctl` would take that program for
 * the database, so drop a file written before this computer started.
 */
async function removeStalePidFile(cluster: string): Promise<void> {
  const path = join(cluster, 'postmaster.pid');
  if (!(await exists(path))) return;
  // The third line is when Postgres started, in seconds since 1970.
  const startedMs = Number((await readFile(path, 'utf8')).split('\n')[2]) * 1000;
  const bootedMs = Date.now() - uptime() * 1000;
  if (startedMs < bootedMs - 60_000) await rm(path);
}

async function configure(cluster: string): Promise<void> {
  await writeFile(
    join(cluster, 'clinickel.conf'),
    [
      // Only this computer: clinic devices talk to the server, never to the database.
      "listen_addresses = '127.0.0.1'",
      "unix_socket_directories = ''",
      // Failing statements would put patient details into the database log.
      'log_min_error_statement = panic',
      'log_error_verbosity = terse',
      '',
    ].join('\n'),
  );
  const main = join(cluster, 'postgresql.conf');
  const include = "include_if_exists = 'clinickel.conf'";
  if (!(await readFile(main, 'utf8')).includes(include)) await appendFile(main, `\n${include}\n`);
}

async function asAdmin(url: string, work: (client: pg.Client) => Promise<void>): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}

/** Stops a database left running by a server that was killed. Does nothing if none is. */
export async function stopLocalDatabase(dataDir: string): Promise<void> {
  const cluster = join(resolve(dataDir), 'postgres');
  if (!(await exists(join(cluster, 'postmaster.pid')))) return;
  const { pg_ctl } = await binaries();
  await removeStalePidFile(cluster);
  if ((await run(pg_ctl, ['status', '-D', cluster])) !== 0) return;
  const code = await run(pg_ctl, ['stop', '-w', '-m', 'fast', '-D', cluster]);
  if (code !== 0) throw new LocalDatabaseError(`Postgres did not stop (code ${code})`);
}

/**
 * Starts the Postgres that ships with Clinickel, creating it on first use, and
 * brings its schema up to date. Needs no internet, Docker or installed Postgres.
 */
export async function startLocalDatabase(options: LocalDatabaseOptions): Promise<LocalDatabase> {
  const dataDir = resolve(options.dataDir);
  const cluster = join(dataDir, 'postgres');
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await chmod(dataDir, 0o700);
  const secret = await passwords(dataDir);
  if (!(await exists(join(cluster, 'PG_VERSION')))) {
    await createCluster(cluster, dataDir, secret.admin);
  }
  await configure(cluster);

  const { pg_ctl } = await binaries();
  await removeStalePidFile(cluster);
  // A server that crashed leaves its database running: use it rather than fail.
  const running = (await run(pg_ctl, ['status', '-D', cluster])) === 0;
  let port = options.port;
  if (running) {
    port = Number((await readFile(join(cluster, 'postmaster.pid'), 'utf8')).split('\n')[3]);
  } else {
    const log = join(dataDir, 'postgres.log');
    const code = await run(pg_ctl, ['start', '-w', '-D', cluster, '-l', log, '-o', `-p ${port}`]);
    if (code !== 0) throw new LocalDatabaseError(`Postgres did not start; see ${log}`);
  }

  const stop = async () => {
    const code = await run(pg_ctl, ['stop', '-w', '-m', 'fast', '-D', cluster]);
    if (code !== 0) throw new LocalDatabaseError(`Postgres did not stop (code ${code})`);
  };
  const urlFor = (user: string, password: string, database = DATABASE) =>
    `postgres://${user}:${password}@127.0.0.1:${port}/${database}`;
  const adminUrl = urlFor(ADMIN_USER, secret.admin);

  try {
    await asAdmin(urlFor(ADMIN_USER, secret.admin, 'postgres'), async (client) => {
      const found = await client.query('select 1 from pg_database where datname = $1', [DATABASE]);
      if (found.rowCount === 0) await client.query(`create database ${DATABASE}`);
    });
    await migrateDatabase(adminUrl, options.schemaVersion);
    await asAdmin(adminUrl, async (client) => {
      const password = client.escapeLiteral(secret.app);
      await client.query(`alter role ${APP_USER} login password ${password}`);
    });
  } catch (error) {
    await stop();
    throw error;
  }

  return { url: urlFor(APP_USER, secret.app), adminUrl, stop };
}
