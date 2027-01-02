import { recordVitalsInput } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import {
  centileOf,
  childFor,
  growthChart,
  GROWTH_MEASURES,
  lmsAt,
  OLDEST_CHILD_DAYS,
  standingOf,
  valueAt,
} from './growth.ts';
import { bmiOf, readVital, standingReadings, takenAtAllowed, weightFor } from './readings.ts';

const girl = { sex: 'female', dateOfBirth: '2025-01-01' } as const;

describe('child growth', () => {
  it('gives the medians WHO publishes', () => {
    const median = (
      measure: (typeof GROWTH_MEASURES)[number],
      sex: 'female' | 'male',
      day: number,
    ) => Math.round((lmsAt(measure, sex, day)?.m ?? 0) * 10) / 10;
    expect(median('weight', 'male', 0)).toBe(3.3);
    expect(median('weight', 'female', 0)).toBe(3.2);
    expect(median('weight', 'male', 365)).toBe(9.6);
    expect(median('height', 'male', 0)).toBe(49.9);
    expect(median('height', 'female', 365)).toBe(74);
    expect(median('head', 'male', 0)).toBe(34.5);
    expect(median('height', 'male', Math.round(228 * 30.4375))).toBe(176.5);
    expect(median('height', 'female', Math.round(228 * 30.4375))).toBe(163.2);
  });

  it('steps down from length to standing height at two years', () => {
    const at = (day: number) => lmsAt('height', 'male', day)?.m ?? 0;
    expect(at(730) - at(731)).toBeGreaterThan(0.6);
  });

  it('places a reading, and gives no figure far outside', () => {
    const median = lmsAt('weight', 'female', 365);
    if (!median) throw new Error('no reference');
    const middle = standingOf('weight', girl, '2026-01-01', median.m);
    expect(middle && 'centile' in middle && Math.round(middle.centile)).toBe(50);
    const third = standingOf('weight', girl, '2026-01-01', valueAt(-1.880794, median));
    expect(third && 'centile' in third && Math.round(third.centile)).toBe(3);
    expect(standingOf('weight', girl, '2026-01-01', 30)).toEqual({ beyond: 'above' });
    expect(standingOf('weight', girl, '2026-01-01', 3)).toEqual({ beyond: 'below' });
    expect(centileOf(1.036433)).toBeCloseTo(85, 2);
  });

  it('covers only the ages of each reference', () => {
    expect(standingOf('head', girl, '2031-06-01', 50)).toBeNull();
    expect(standingOf('weight', girl, '2036-06-01', 40)).toBeNull();
    expect(standingOf('weight', girl, '2024-12-31', 3)).toBeNull();
    expect(lmsAt('height', 'female', OLDEST_CHILD_DAYS + 1)).toBeNull();
    expect(growthChart('head', 'female', 2000)).toBeNull();
    expect(growthChart('weight', 'male', 400)?.months.at(-1)).toBe(24);
    expect(growthChart('height', 'male', 3000)?.months).toEqual(expect.arrayContaining([60, 228]));
  });

  it('draws lines that never cross, at every age of every measure', () => {
    for (const measure of GROWTH_MEASURES) {
      for (const sex of ['female', 'male'] as const) {
        for (const day of [100, 1500, 2500]) {
          const chart = growthChart(measure, sex, day);
          chart?.months.forEach((_, index) => {
            const values = chart.lines.map((line) => line.values[index] ?? 0);
            expect(values).toEqual([...values].sort((a, b) => b - a));
          });
        }
      }
    }
  });

  it('needs an exact date of birth, a sex the reference has, and a child', () => {
    const patient = {
      sex: 'male',
      dateOfBirth: '2024-05-05',
      dateOfBirthEstimated: false,
    } as const;
    expect(childFor(patient, '2027-01-02')).toMatchObject({ sex: 'male' });
    expect(childFor({ ...patient, sex: 'other' }, '2027-01-02')).toBe('sex');
    expect(childFor({ ...patient, dateOfBirthEstimated: true }, '2027-01-02')).toBe('birth_date');
    expect(childFor({ ...patient, dateOfBirth: null }, '2027-01-02')).toBe('birth_date');
    expect(childFor({ ...patient, dateOfBirth: '1990-01-01' }, '2027-01-02')).toBe('adult');
  });
});

describe('readings', () => {
  const blank = {
    patientId: '01890a5d-ac96-774b-bcce-b302099a8057',
    takenAt: '2027-01-02T05:00:00Z',
  };

  it('takes only what could have been measured', () => {
    const ok = (values: object) => recordVitalsInput.safeParse({ ...blank, ...values }).success;
    expect(ok({ weightKg: 12.45 })).toBe(true);
    expect(ok({ temperatureF: 101.2, systolic: 120, diastolic: 80 })).toBe(true);
    expect(ok({})).toBe(false);
    expect(ok({ systolic: 120 })).toBe(false);
    expect(ok({ systolic: 80, diastolic: 120 })).toBe(false);
    expect(ok({ temperatureF: 37 })).toBe(false);
    expect(ok({ pulse: 72.5 })).toBe(false);
  });

  it('reads what is typed', () => {
    expect(readVital('weightKg', ' 12,45 ')).toBe(12.45);
    expect(readVital('temperatureF', '98.6')).toBe(98.6);
    expect(readVital('pulse', '')).toBeNull();
    expect(readVital('pulse', 'fast')).toBeUndefined();
    expect(readVital('spo2', '101')).toBeUndefined();
    expect(bmiOf(70, 175)).toBe(22.9);
    expect(bmiOf(70, null)).toBeNull();
  });

  it('leaves out what was struck, and what struck it', () => {
    const rows = [
      { id: 'a', strikesId: null },
      { id: 'b', strikesId: null },
      { id: 'c', strikesId: 'a' },
      { id: 'd', strikesId: 'a' },
    ];
    expect(standingReadings(rows).map((row) => row.id)).toEqual(['b']);
  });

  it('accepts a reading queued during an outage, not one from the future', () => {
    const now = new Date('2027-01-02T10:00:00Z');
    expect(takenAtAllowed(new Date('2026-12-20T10:00:00Z'), now)).toBe(true);
    expect(takenAtAllowed(new Date('2026-11-20T10:00:00Z'), now)).toBe(false);
    expect(takenAtAllowed(new Date('2027-01-02T10:05:00Z'), now)).toBe(true);
    expect(takenAtAllowed(new Date('2027-01-02T11:00:00Z'), now)).toBe(false);
  });

  it('prints only a recent weight', () => {
    const readings = [
      { date: '2027-01-03', weightKg: 13 },
      { date: '2027-01-01', weightKg: null },
      { date: '2026-12-20', weightKg: 12.5 },
    ];
    expect(weightFor(readings, '2027-01-02')).toEqual({ kg: 12.5, date: '2026-12-20' });
    expect(weightFor(readings, '2027-03-01')).toBeNull();
  });
});
