/** `install`, `restore` and `verify`, run from a release by the person setting up the hub. */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { stopLocalDatabase } from '@clinickel/db';
import { parseRecoveryCode, restoreBackup, verifyBackup } from '@clinickel/server';
import { installHub } from './install.ts';
import { layout, readSettings, writeSettings, type Settings } from './layout.ts';
import { run } from './run.ts';
import { serviceFor } from './service.ts';
import { holder } from './supervisor.ts';

/** This file is `<release>/hub/cli.mjs`. */
const RELEASE = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_ROOT: Record<string, string> = {
  darwin: '/Library/Application Support/Clinickel',
  linux: '/opt/clinickel',
  win32: join(process.env.ProgramData ?? 'C:\\ProgramData', 'Clinickel'),
};

const SETTING_FLAGS = {
  'cloud-url': 'CLINICKEL_CLOUD_URL',
  'sync-key': 'CLINICKEL_SYNC_KEY',
  'update-url': 'CLINICKEL_UPDATE_URL',
  'update-key': 'CLINICKEL_UPDATE_PUBLIC_KEY',
  'backup-copy-dir': 'CLINICKEL_BACKUP_COPY_DIR',
  port: 'CLINICKEL_PORT',
  'https-port': 'CLINICKEL_HTTPS_PORT',
  'database-port': 'CLINICKEL_DATABASE_PORT',
} as const;

const USAGE = `Usage:
  install [--root DIR] [--user NAME] [--no-service] [${Object.keys(SETTING_FLAGS)
    .map((flag) => `--${flag} VALUE`)
    .join('] [')}]
  restore BACKUP_FILE [--root DIR] [--user NAME]
  verify BACKUP_FILE`;

const say = (line: string) => process.stdout.write(`${line}\n`);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: 'string' },
    user: { type: 'string' },
    'no-service': { type: 'boolean' },
    ...(Object.fromEntries(
      Object.keys(SETTING_FLAGS).map((flag) => [flag, { type: 'string' }]),
    ) as Record<keyof typeof SETTING_FLAGS, { type: 'string' }>),
  },
});
const [command, argument] = positionals;
const root = resolve(values.root ?? DEFAULT_ROOT[process.platform] ?? 'clinickel-hub');
const at = layout(root);
const asRoot = process.getuid?.() === 0;

function serviceUser(): string {
  const user = values.user ?? process.env.SUDO_USER ?? userInfo().username;
  if (user === 'root') throw new Error('Name the account the hub runs as: --user NAME');
  return user;
}

/** Files made with sudo belong to root; the hub must own them. */
async function handOver(): Promise<void> {
  if (asRoot) await run('chown', ['-R', serviceUser(), root]);
}

/** Asked for, never taken as an argument: arguments are visible to other programs. */
async function recoveryCode(): Promise<{ typed: string; key: Buffer }> {
  let typed = process.env.CLINICKEL_BACKUP_KEY;
  if (!typed) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    typed = await prompt.question('Recovery code: ');
    prompt.close();
  }
  const key = parseRecoveryCode(typed);
  if (!key) throw new Error('That is not a recovery code: 32 letters and digits');
  return { typed, key };
}

async function install(): Promise<void> {
  const settings: Settings = {};
  for (const [flag, name] of Object.entries(SETTING_FLAGS)) {
    const value = values[flag as keyof typeof SETTING_FLAGS];
    if (value !== undefined) settings[name] = value;
  }
  // The key may come by the environment, to stay out of the shell's history.
  if (process.env.CLINICKEL_SYNC_KEY) settings.CLINICKEL_SYNC_KEY = process.env.CLINICKEL_SYNC_KEY;

  const user = values['no-service'] ? undefined : serviceUser();
  const result = await installHub({ from: RELEASE, root, settings });
  await handOver();
  say(`Installed Clinickel hub ${result.version} in ${root}`);
  if (result.recoveryCode) {
    say(`\nRECOVERY CODE  ${result.recoveryCode}`);
    say('Write it down and keep it away from this computer. Backups cannot be read without it.\n');
  }
  if (!user) {
    say(`Start it with: "${join(root, 'node')}" "${at.supervisor}"`);
    return;
  }
  const merged = await readSettings(at);
  const ports = [merged.CLINICKEL_PORT || '3000', merged.CLINICKEL_HTTPS_PORT || '3443'];
  const service = serviceFor(process.platform, { root, user, ports: ports.map(Number) });
  try {
    await writeFile(service.file.path, service.file.content, { mode: 0o644 });
    for (const [program = '', ...args] of service.before) {
      await run(program, args).catch(() => {});
    }
    for (const [program = '', ...args] of service.commands) await run(program, args);
    say('It is running, and starts when the computer does.');
  } catch (error) {
    say('Installed, but start on boot could not be set up. Run again as an administrator.');
    throw error;
  }
}

async function restore(file: string): Promise<void> {
  if (await holder(at.lock)) throw new Error('Stop the hub before restoring');
  const { typed, key } = await recoveryCode();
  const settings = await readSettings(at);
  const port = Number(settings.CLINICKEL_DATABASE_PORT || 54329);
  const result = await restoreBackup({ file: resolve(file), key, dataDir: at.data, port });
  // The restored hub goes on with the same code, and the same link to the cloud.
  await writeSettings(at, { ...result.settings, ...settings, CLINICKEL_BACKUP_KEY: typed });
  await handOver();
  say('Restored. Start the hub. Everyone signs in again.');
  say('A device removed after this backup was made must be removed again.');
  if (result.setAside) say(`The data that was here is in ${result.setAside}`);
}

if (command === 'install') await install();
else if (command === 'restore' && argument) await restore(argument);
else if (command === 'verify' && argument) {
  const { key } = await recoveryCode();
  await verifyBackup(resolve(argument), key);
  say('The backup is whole and this code opens it.');
} else if (command === 'stop-database' && argument && existsSync(argument)) {
  await stopLocalDatabase(argument);
} else {
  say(USAGE);
  process.exitCode = 1;
}
