/**
 * Makes a release for the computer this runs on: the server and tools each as one file, the
 * migrations, the staff app, the Postgres that ships with Clinickel and the Node that runs it.
 * The folder has no links into the repository, so it works wherever it is copied.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import {
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { VERSION_PATTERN } from './layout.ts';
import { signManifest } from './manifest.ts';
import { run } from './run.ts';
import { platformName } from './stage.ts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const ENTRIES = {
  'server/main.mjs': 'apps/server/src/main.ts',
  'hub/cli.mjs': 'apps/hub/src/cli.ts',
  'hub/supervisor.mjs': 'apps/hub/src/supervisor-main.ts',
};

function postgresPackage(): { name: string; dir: string } {
  const system = process.platform === 'win32' ? 'windows' : process.platform;
  const name = `@embedded-postgres/${system}-${process.arch}`;
  const require = createRequire(join(REPO, 'packages/db/package.json'));
  let dir = dirname(require.resolve(name));
  while (!existsSync(join(dir, 'package.json'))) dir = dirname(dir);
  return { name, dir };
}

/**
 * The Postgres package holds each library under several names as whole copies. Links in their
 * place make the download far smaller. Windows would need rights to make them.
 */
async function linkDuplicates(dir: string): Promise<void> {
  if (process.platform === 'win32') return;
  const first = new Map<string, string>();
  for (const name of (await readdir(dir)).sort()) {
    const path = join(dir, name);
    if (!(await lstat(path)).isFile()) continue;
    const content = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');
    const same = first.get(content);
    if (!same) first.set(content, name);
    else {
      await rm(path);
      await symlink(same, path);
    }
  }
}

export async function buildRelease({
  version,
  out,
  web = join(REPO, 'apps/web/dist'),
}: {
  version: string;
  out: string;
  /** The built staff app. */
  web?: string;
}) {
  if (!VERSION_PATTERN.test(version)) throw new Error('A version looks like 1.2.3');
  const dir = resolve(out);
  await rm(dir, { recursive: true, force: true });

  for (const [output, entry] of Object.entries(ENTRIES)) {
    await build({
      entryPoints: [join(REPO, entry)],
      outfile: join(dir, output),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node24',
      // Some dependencies are CommonJS and call `require`.
      banner: {
        js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
      },
      // An optional driver of `pg` that is not installed.
      external: ['pg-native'],
      logLevel: 'error',
    });
  }
  await cp(join(REPO, 'packages/db/migrations'), join(dir, 'migrations'), { recursive: true });
  if (!existsSync(join(web, 'index.html'))) throw new Error('Build the web app first');
  await cp(web, join(dir, 'web'), { recursive: true });
  const postgres = postgresPackage();
  await cp(postgres.dir, join(dir, 'node_modules', postgres.name), {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) => !source.slice(postgres.dir.length).includes('node_modules'),
  });
  await linkDuplicates(join(dir, 'node_modules', postgres.name, 'native', 'lib'));
  const node = process.platform === 'win32' ? 'node.exe' : 'node';
  await mkdir(join(dir, 'runtime'));
  await copyFile(process.execPath, join(dir, 'runtime', node));
  await chmod(join(dir, 'runtime', node), 0o755);
  if (process.platform === 'win32') {
    await writeFile(
      join(dir, 'install.cmd'),
      '@"%~dp0runtime\\node.exe" "%~dp0hub\\cli.mjs" install %*\r\n',
    );
  } else {
    await writeFile(
      join(dir, 'install.sh'),
      '#!/bin/sh\nd=$(dirname "$0")\nexec "$d/runtime/node" "$d/hub/cli.mjs" install "$@"\n',
      { mode: 0o755 },
    );
  }
  const release = { version, platform: platformName() };
  await writeFile(join(dir, 'release.json'), JSON.stringify(release));
  return dir;
}

/** Packs a built release into a feed folder, described and signed. */
export async function publishRelease({
  dir,
  feed,
  privateKey,
}: {
  dir: string;
  feed: string;
  privateKey: string;
}): Promise<void> {
  const { version, platform } = JSON.parse(await readFile(join(dir, 'release.json'), 'utf8')) as {
    version: string;
    platform: string;
  };
  await mkdir(feed, { recursive: true });
  const archive = `clinickel-hub-${version}-${platform}.tar.gz`;
  const path = join(feed, archive);
  await run('tar', ['-czf', path, '-C', dir, '.']);
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  const signed = signManifest(
    { version, platform, archive, bytes: (await stat(path)).size, sha256: hash.digest('hex') },
    privateKey,
  );
  // The description last, so that it never names an archive that is not there yet.
  await writeFile(join(feed, `${platform}.json`), JSON.stringify(signed));
}
