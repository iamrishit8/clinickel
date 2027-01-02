import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  appointments,
  certificates,
  queueEntries,
  signedPrescriptions,
  vitalReadings,
} from '../schema/index.ts';
import { createTestDatabase, type TestDatabase } from '../testing.ts';
import { seedDemoActivity } from './activity.ts';
import { DEMO_CLINIC_ID, seedDemoClinic } from './demo.ts';

let test: TestDatabase;
/** A Saturday morning in India, so that a Sunday falls in the week booked. */
const saturday = new Date('2027-01-02T06:00:00Z');
const sunday = new Date('2027-01-03T06:00:00Z');

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 60_000);
afterAll(() => test.database.close());

const read = () =>
  test.database.withTenant(DEMO_CLINIC_ID, async (tx) => ({
    tokens: await tx.select().from(queueEntries),
    bookings: await tx.select().from(appointments),
    signed: await tx.select().from(signedPrescriptions),
    papers: await tx.select().from(certificates),
    vitals: await tx.select().from(vitalReadings),
  }));

describe('demo activity', () => {
  it('fills past visits, today’s queue and the week ahead, once', async () => {
    expect(await seedDemoActivity(test.database, saturday)).toEqual([
      'demo-paper',
      'demo-paper-read',
      'demo-paper-checked',
      'demo-history',
      'demo-day:2027-01-02',
      'demo-last-month-bills',
      'demo-bills:2027-01-02',
      'demo-discounts:2027-01-02',
      'demo-payments',
      'demo-corrections',
      'demo-expenses',
      'demo-last-month-expense',
      'demo-insurance',
      'demo-cash:2027-01-02',
    ]);
    expect(await seedDemoActivity(test.database, saturday)).toEqual([]);
    const demo = await read();
    const today = demo.tokens.filter((one) => one.date === '2027-01-02');
    expect(new Set(today.map((one) => one.status)).size).toBe(5);
    expect(new Set(today.map((one) => `${one.membershipId}:${one.number}`)).size).toBe(
      today.length,
    );
    expect(demo.bookings.some((one) => one.date === '2027-01-08')).toBe(true);
    expect(demo.bookings.some((one) => one.date === '2027-01-03')).toBe(false);
    expect(demo.papers).toHaveLength(4);
    expect(demo.papers.every((one) => /^[A-Za-z0-9_-]{22}$/.test(one.code))).toBe(true);
    expect(demo.vitals.every((one) => one.takenAt <= saturday)).toBe(true);
  });

  it('claims no safety check on what it signs', async () => {
    const { signed } = await read();
    expect(signed.length).toBeGreaterThan(5);
    for (const { safety } of signed) {
      expect(safety).toMatchObject({ source: null, notChecked: [{ what: 'database_missing' }] });
    }
  });

  it('adds only a new day’s queue and bookings the next day', async () => {
    const before = await read();
    expect(await seedDemoActivity(test.database, sunday)).toEqual([
      'demo-day:2027-01-03',
      'demo-bills:2027-01-03',
      'demo-discounts:2027-01-03',
      'demo-cash:2027-01-03',
    ]);
    const after = await read();
    expect(after.signed).toHaveLength(before.signed.length);
    expect(after.tokens.some((one) => one.date === '2027-01-03')).toBe(true);
    // Only the day that has just come within the week is new.
    const added = after.bookings.slice(before.bookings.length);
    expect(new Set(added.map((one) => one.date))).toEqual(new Set(['2027-01-09']));
  });
});
