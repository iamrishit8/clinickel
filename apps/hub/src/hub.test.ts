import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderReleaseFeed, releaseFeed } from '@clinickel/adapters';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isNewer, layout, readSettings, writeSettings, writeState } from './layout.ts';
import { newSigningKey, openManifest, signManifest, type Manifest } from './manifest.ts';
import { serviceFor } from './service.ts';
import { stageRelease } from './stage.ts';
import { holder, quietHour } from './supervisor.ts';
import { rollBack, TRIAL_TIMINGS } from './update.ts';

let root: string;
beforeEach(async () => (root = await mkdtemp(join(tmpdir(), 'clinickel-hub-'))));
afterEach(() => rm(root, { recursive: true, force: true }));

const signing = newSigningKey();
const manifest: Manifest = {
  version: '1.1.0',
  platform: 'test',
  archive: 'hub.tar.gz',
  bytes: 3,
  sha256: '0'.repeat(64),
};

async function publish(signed: { manifest: string; signature: string }) {
  await writeFile(join(root, 'test.json'), JSON.stringify(signed));
  await writeFile(join(root, 'hub.tar.gz'), 'abc');
  return {
    at: layout(join(root, 'hub')),
    feed: folderReleaseFeed(root),
    publicKey: signing.publicKey,
    platform: 'test',
  };
}

describe('versions', () => {
  it('compares by number, not by letter', () => {
    expect(isNewer('1.10.0', '1.9.3')).toBe(true);
    expect(isNewer('1.9.3', '1.10.0')).toBe(false);
    expect(isNewer('2.0.0', '2.0.0')).toBe(false);
  });
});

describe('a release from the feed', () => {
  const state = { current: '1.0.0', bad: [] };

  it('is refused unless the publisher signed it', async () => {
    const forged = signManifest(manifest, newSigningKey().privateKey);
    await expect(stageRelease({ ...(await publish(forged)), state })).rejects.toThrow('signed');
    const signed = signManifest(manifest, signing.privateKey);
    const altered = { ...signed, manifest: signed.manifest.replace('1.1.0', '9.0.0') };
    expect(() => openManifest(altered, signing.publicKey)).toThrow('signed');
  });

  it('is refused when the download is not what was signed', async () => {
    const options = await publish(signManifest(manifest, signing.privateKey));
    await expect(stageRelease({ ...options, state })).rejects.toThrow('not what was signed');
  });

  it('is passed over when older, known to be bad, or already waiting', async () => {
    const options = await publish(signManifest(manifest, signing.privateKey));
    for (const found of [
      { current: '1.1.0', bad: [] },
      { current: '2.0.0', bad: [] },
      { current: '1.0.0', bad: ['1.1.0'] },
      { current: '1.0.0', bad: [], staged: '1.1.0' },
    ]) {
      expect(await stageRelease({ ...options, state: found })).toBeUndefined();
    }
  });

  it('comes over HTTPS, except from this computer', () => {
    expect(() => releaseFeed('http://updates.example/hub')).toThrow('HTTPS');
    expect(() => releaseFeed('http://localhost:8080/hub')).not.toThrow();
  });
});

describe('an update cut off by a power failure', () => {
  it('puts the database back, and only a version that failed is not tried again', async () => {
    const at = layout(root);
    await mkdir(at.database, { recursive: true });
    await mkdir(at.snapshot);
    await writeFile(join(at.database, 'row'), 'changed by the new version');
    await writeFile(join(at.snapshot, 'row'), 'as before');
    const context = {
      at,
      env: () => ({}),
      output: () => {},
      log: () => {},
      timings: TRIAL_TIMINGS,
    };
    const trying = { current: '1.1.0', trial: { from: '1.0.0', to: '1.1.0' }, bad: [] };
    await writeState(at, trying);

    const state = await rollBack(context, trying, { failed: false });
    expect(state).toMatchObject({ current: '1.0.0', bad: [] });
    expect(await readFile(join(at.database, 'row'), 'utf8')).toBe('as before');
    // Run again, as after a second cut: nothing changes.
    expect(await rollBack(context, state, { failed: false })).toEqual(state);
    expect(await rollBack(context, trying, { failed: true })).toMatchObject({ bad: ['1.1.0'] });
  });
});

describe('the lock left by a hub', () => {
  it('counts only while its process runs, and not from before a restart', async () => {
    const lock = join(root, 'supervisor.pid');
    await writeFile(lock, String(process.ppid));
    expect(await holder(lock)).toBe(process.ppid);
    await utimes(lock, new Date(0), new Date(0));
    expect(await holder(lock)).toBeUndefined();
  });
});

describe('settings', () => {
  it('keep values with spaces and equals signs, and refuse new lines', async () => {
    const at = layout(root);
    const settings = { CLINICKEL_BACKUP_COPY_DIR: '/Volumes/My Disk', KEY: 'a=b==' };
    await writeSettings(at, settings);
    expect(await readSettings(at)).toEqual(settings);
    await expect(writeSettings(at, { KEY: 'a\nOTHER=1' })).rejects.toThrow('one line');
  });
});

describe('updates', () => {
  it('wait for the three quiet hours', () => {
    const at = (hour: number) => quietHour(new Date(2026, 0, 1, hour, 59), 2);
    expect([1, 2, 4, 5].map(at)).toEqual([false, true, true, false]);
  });
});

describe('start on boot', () => {
  const options = { root: '/opt/Clinic & hub', user: 'clinic', ports: [3000, 3443] };

  it('runs the supervisor as the named account, never as root', () => {
    const mac = serviceFor('darwin', options);
    expect(mac.file.content).toContain('<key>UserName</key><string>clinic</string>');
    expect(mac.file.content).toContain('/opt/Clinic &amp; hub/supervisor.mjs');
    expect(mac.file.content).toContain('<key>RunAtLoad</key><true/>');
    const linux = serviceFor('linux', options);
    expect(linux.file.content).toContain('User=clinic');
    expect(linux.file.content).toContain('"/opt/Clinic & hub/supervisor.mjs"');
    expect(linux.commands).toContainEqual(['systemctl', 'enable', 'clinickel-hub']);
  });

  it('on Windows starts at boot, locks the folder down and opens both ports', () => {
    const windows = serviceFor('win32', options);
    expect(windows.file.content).toContain('<BootTrigger>');
    const commands = windows.commands.map((command) => command.join(' '));
    expect(commands[0]).toContain('/inheritance:r');
    expect(commands.filter((c) => c.startsWith('netsh'))).toHaveLength(2);
  });
});
