/**
 * The whole path with a real release: built, installed, kept running, backed up, updated over a
 * signed feed, rolled back from a broken version, and restored. Needs no internet.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort } from '@clinickel/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { buildRelease, publishRelease } from './build.ts';
import { installHub } from './install.ts';
import { layout, readSettings, readState } from './layout.ts';
import { newSigningKey } from './manifest.ts';
import { run } from './run.ts';
import { runtimeOf } from './server-process.ts';
import { supervise, SUPERVISOR_TIMINGS } from './supervisor.ts';
import { TRIAL_TIMINGS } from './update.ts';

const SLOW = 15 * 60_000;
/** Longer than the hub's own limit for a new version, so a busy machine is not taken for a fault. */
const PATIENCE = TRIAL_TIMINGS.readyMs + 60_000;

const made: string[] = [];
afterAll(async () => {
  for (const dir of made) await rm(dir, { recursive: true, force: true });
});

async function until(found: () => Promise<boolean> | boolean, what: string): Promise<void> {
  const deadline = Date.now() + PATIENCE;
  while (!(await found())) {
    if (Date.now() > deadline) throw new Error(`Gave up waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 250));
  }
}

const healthy = (port: number) =>
  fetch(`http://127.0.0.1:${port}/health/ready`).then(
    (response) => response.ok,
    () => false,
  );

describe('an installed hub', () => {
  it(
    'runs, backs up, updates, rolls back and restores',
    async () => {
      const work = await mkdtemp(join(tmpdir(), 'clinickel-release-'));
      made.push(work);
      const web = join(work, 'web');
      await mkdir(web);
      await writeFile(join(web, 'index.html'), '<title>hub</title>');
      const built = (version: string) => buildRelease({ version, web, out: join(work, version) });
      const feed = join(work, 'feed');
      const signing = newSigningKey();
      const publish = (dir: string) =>
        publishRelease({ dir, feed, privateKey: signing.privateKey });

      // A folder name with a space, as on macOS and Windows.
      const root = join(work, 'Clinickel hub');
      const [port, httpsPort, databasePort] = [
        await freePort(),
        await freePort(),
        await freePort(),
      ];
      const installed = await installHub({
        from: await built('1.0.0'),
        root,
        settings: {
          CLINICKEL_HOST: '127.0.0.1',
          CLINICKEL_PORT: String(port),
          CLINICKEL_HTTPS_PORT: String(httpsPort),
          CLINICKEL_DATABASE_PORT: String(databasePort),
          CLINICKEL_UPDATE_URL: `file://${encodeURI(feed)}`,
          CLINICKEL_UPDATE_PUBLIC_KEY: signing.publicKey,
        },
      });
      expect(installed.recoveryCode).toBeDefined();
      const at = layout(root);

      const stop = new AbortController();
      const supervisor = supervise({
        root,
        signal: stop.signal,
        timings: {
          ...SUPERVISOR_TIMINGS,
          tickMs: 250,
          firstCheckMs: 0,
          checkMs: 2000,
          pollMs: 250,
          steadyMs: 1000,
        },
        // Always the quiet hour.
        now: () => new Date(2026, 0, 1, 2, 30),
      });
      let backup = '';
      try {
        await until(() => healthy(port), 'the first start');
        expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toContain('hub');
        const backups = join(at.data, 'backups');
        await until(async () => {
          const names = await readdir(backups).catch(() => []);
          backup = join(backups, names.find((name) => name.endsWith('.backup')) ?? '');
          return backup.endsWith('.backup');
        }, 'the first backup');

        await publish(await built('1.1.0'));
        await until(async () => {
          const state = await readState(at);
          // Say so at once: waiting cannot help a version the hub has given up on.
          // The hub's own log says why; without it a failure on GitHub cannot be explained.
          if (state.bad.includes('1.1.0')) {
            const log = await readFile(at.log, 'utf8');
            throw new Error(`The hub rejected the good update:\n${log.slice(-4000)}`);
          }
          return state.current === '1.1.0' && !state.trial;
        }, 'the update');
        await until(() => healthy(port), 'the new version');
        expect(existsSync(at.snapshot)).toBe(false);

        const broken = await built('1.2.0');
        await writeFile(join(broken, 'server', 'main.mjs'), 'process.exit(1);');
        await publish(broken);
        await until(async () => (await readState(at)).bad.includes('1.2.0'), 'the rollback');
        await until(() => healthy(port), 'the old version again');
        expect(await readState(at)).toMatchObject({ current: '1.1.0', previous: '1.0.0' });
        expect(existsSync(at.release('1.2.0'))).toBe(false);
      } finally {
        stop.abort();
        await supervisor;
      }
      expect(await healthy(port)).toBe(false);
      expect(existsSync(join(at.database, 'postmaster.pid'))).toBe(false);

      // Restore with the installed tool, as the person at the clinic would.
      const release = at.release('1.1.0');
      const code = (await readSettings(at)).CLINICKEL_BACKUP_KEY;
      await run(
        runtimeOf(release),
        [join(release, 'hub', 'cli.mjs'), 'restore', backup, '--root', root],
        { ...process.env, CLINICKEL_BACKUP_KEY: code },
      );
      const aside = (await readdir(root)).filter((name) => name.startsWith('data.before-restore'));
      expect(aside).toHaveLength(1);
      expect(await readFile(join(at.data, 'tls', 'authority.crt'), 'utf8')).toBe(
        await readFile(join(root, aside[0] ?? '', 'tls', 'authority.crt'), 'utf8'),
      );

      // What the service manager runs. Killed outright, it must not leave the server behind.
      const installedSupervisor = () =>
        spawn(join(root, 'node'), [at.supervisor], { stdio: 'inherit' });
      for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
        const running = installedSupervisor();
        await until(() => healthy(port), 'the restored hub');
        const ended = once(running, 'exit');
        running.kill(signal);
        await ended;
        await until(async () => !(await healthy(port)), 'the server to stop');
        await until(() => !existsSync(join(at.database, 'postmaster.pid')), 'the database');
      }
    },
    SLOW,
  );
});
