import { createHash } from 'node:crypto';
import { idFrom } from '@clinickel/core';
import { and, eq } from 'drizzle-orm';
import type { Database, TenantTx } from '../database.ts';
import { seedRuns } from '../schema/index.ts';

export interface SeedContext {
  clinicId: string;
  /** A stable ID for a name such as `patient:4`, the same on every machine. */
  id(key: string): string;
}

export interface Seed {
  /** Never rename or edit a released seed: add a new one. */
  name: string;
  run(tx: TenantTx, context: SeedContext): Promise<void>;
}

const SEED_EPOCH = Date.UTC(2026, 0, 1);

export function seedContext(clinicId: string): SeedContext {
  return {
    clinicId,
    id: (key) => idFrom(SEED_EPOCH, createHash('sha256').update(`${clinicId}:${key}`).digest()),
  };
}

/**
 * Applies, in order, the seeds this clinic does not have yet. Each runs in its
 * own transaction under row-level security. Returns the names applied.
 */
export async function runSeeds(
  database: Database,
  clinicId: string,
  seeds: readonly Seed[],
): Promise<string[]> {
  const context = seedContext(clinicId);
  const applied: string[] = [];
  for (const seed of seeds) {
    const ran = await database.withTenant(clinicId, async (tx) => {
      const done = await tx
        .select({ name: seedRuns.name })
        .from(seedRuns)
        .where(and(eq(seedRuns.clinicId, clinicId), eq(seedRuns.name, seed.name)));
      if (done.length > 0) return false;
      await seed.run(tx, context);
      await tx.insert(seedRuns).values({ clinicId, name: seed.name });
      return true;
    });
    if (ran) applied.push(seed.name);
  }
  return applied;
}
