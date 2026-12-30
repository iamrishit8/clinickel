import { readdir, readFile } from 'node:fs/promises';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR } from './migrate.ts';
import * as schema from './schema/index.ts';

describe('migrations', () => {
  it('are up to date with the schema (run `pnpm --filter @clinickel/db generate`)', async () => {
    const meta = `${MIGRATIONS_DIR}/meta`;
    const latest = (await readdir(meta))
      .filter((file) => file.endsWith('_snapshot.json'))
      .sort()
      .at(-1);
    const before = JSON.parse(await readFile(`${meta}/${latest}`, 'utf8'));
    expect(await generateMigration(before, generateDrizzleJson(schema, before.id))).toEqual([]);
  });
});
