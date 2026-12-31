/**
 * `pnpm --filter @clinickel/hub release keygen <private-key-file>`
 * `pnpm --filter @clinickel/hub release build <version> <out-dir> [<feed-dir> <private-key-file>]`
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildRelease, publishRelease } from './build.ts';
import { newSigningKey } from './manifest.ts';

// pnpm runs this from the package; paths are meant from where the command was typed.
const from = (path: string) => resolve(process.env.INIT_CWD ?? '.', path);

const [command, first, second, feed, keyFile] = process.argv.slice(2).filter((a) => a !== '--');

if (command === 'keygen' && first) {
  const key = newSigningKey();
  await writeFile(from(first), key.privateKey, { mode: 0o600, flag: 'wx' });
  process.stdout.write(
    `Private key saved. Hubs are installed with --update-key ${key.publicKey}\n`,
  );
} else if (command === 'build' && first && second && Boolean(feed) === Boolean(keyFile)) {
  const dir = await buildRelease({ version: first, out: from(second) });
  if (feed && keyFile) {
    const privateKey = await readFile(from(keyFile), 'utf8');
    await publishRelease({ dir, feed: from(feed), privateKey });
  }
  process.stdout.write(`Built ${dir}\n`);
} else {
  process.stdout.write('Usage: keygen <key-file> | build <version> <out> [<feed> <key-file>]\n');
  process.exitCode = 1;
}
