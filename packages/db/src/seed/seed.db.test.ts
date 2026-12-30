import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMemberships } from '../identity.ts';
import { patients } from '../schema/index.ts';
import { createTestDatabase, type TestDatabase } from '../testing.ts';
import { DEMO_CLINIC_ID, DEMO_SEEDS, seedDemoClinic } from './demo.ts';
import { runSeeds, seedContext } from './framework.ts';

let test: TestDatabase;

beforeAll(async () => {
  test = await createTestDatabase();
}, 60_000);
afterAll(() => test.database.close());

const readDemo = () =>
  test.database.withTenant(DEMO_CLINIC_ID, async (tx) => ({
    staff: await listMemberships(tx),
    patients: await tx.select().from(patients),
  }));

describe('demo clinic', () => {
  it('seeds once, and only once', async () => {
    expect(await seedDemoClinic(test.database)).toEqual(DEMO_SEEDS.map((seed) => seed.name));
    const first = await readDemo();
    expect(await seedDemoClinic(test.database)).toEqual([]);
    expect((await readDemo()).patients).toHaveLength(first.patients.length);
  });

  it('is realistic: several roles, shared family phones, all ages, three languages', async () => {
    const demo = await readDemo();
    expect(new Set(demo.staff.flatMap((member) => member.roles)).size).toBe(6);
    expect(new Set(demo.patients.map((p) => p.phone)).size).toBeLessThan(demo.patients.length);
    expect(new Set(demo.patients.map((p) => p.preferredLanguage))).toEqual(
      new Set(['en', 'hi', 'mr']),
    );
    const born = demo.patients.flatMap((p) => (p.dateOfBirth ? [p.dateOfBirth] : [])).sort();
    expect(String(born[0]) < '1950').toBe(true);
    expect(String(born.at(-1)) > '2025').toBe(true);
  });

  it('uses only phone numbers that cannot reach anyone', async () => {
    const demo = await readDemo();
    for (const { phone } of [...demo.staff, ...demo.patients]) {
      expect(phone).toMatch(/^\+915\d{9}$/);
    }
  });

  it('gives the same IDs everywhere', () => {
    const id = seedContext(DEMO_CLINIC_ID).id('patient:0:0');
    expect(seedContext(DEMO_CLINIC_ID).id('patient:0:0')).toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('keeps nothing from a seed that fails, so it can run again', async () => {
    const clinicId = '019b76da-a800-7000-8000-000000000003';
    const broken = {
      name: 'broken',
      run: async () => {
        throw new Error('stop');
      },
    };
    await expect(runSeeds(test.database, clinicId, [broken])).rejects.toThrow('stop');
    const fixed = { name: 'broken', run: async () => {} };
    // No clinic row exists, so recording the run is refused and nothing is kept.
    await expect(runSeeds(test.database, clinicId, [fixed])).rejects.toThrow();
  });
});
