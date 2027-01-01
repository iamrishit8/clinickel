import { describe, expect, it } from 'vitest';
import { checkOpeningHours, periodProblems } from './hours.ts';
import { paiseFromRupees, rupeesFromPaise, setupProgress } from './setup.ts';

const period = (day: number, opens: string, closes: string) => ({ day, opens, closes });

describe('opening hours', () => {
  it('allow a morning and an evening, touching or apart, on any day', () => {
    const periods = [
      period(1, '09:00', '13:00'),
      period(1, '13:00', '15:00'),
      period(2, '09:00', '13:00'),
    ];
    expect(periodProblems(periods).size).toBe(0);
  });

  it('refuse a close before the opening, and overlaps', () => {
    expect([...periodProblems([period(1, '13:00', '09:00')])]).toEqual([[0, 'order']]);
    const overlapping = [period(3, '09:00', '13:00'), period(3, '12:59', '18:00')];
    expect([...periodProblems(overlapping).values()]).toEqual(['overlap', 'overlap']);
    expect(() => checkOpeningHours(overlapping)).toThrow('Check the opening hours.');
  });
});

describe('fees', () => {
  it('are read as whole paise', () => {
    expect(paiseFromRupees('500')).toBe(50_000);
    expect(paiseFromRupees(' 1,200.5 ')).toBe(120_050);
    expect(paiseFromRupees('0')).toBe(0);
    expect(paiseFromRupees('100000')).toBe(10_000_000);
  });

  it('refuse what is not a fee', () => {
    for (const text of ['', '-1', '1.234', 'abc', '100000.01', '1e3']) {
      expect(paiseFromRupees(text), text).toBeUndefined();
    }
  });

  it('are written back as typed', () => {
    expect(rupeesFromPaise(50_000)).toBe('500');
    expect(rupeesFromPaise(120_050)).toBe('1200.50');
  });
});

describe('setup progress', () => {
  const branches = [
    { id: 'a', active: true },
    { id: 'b', active: false },
  ];

  it('asks for hours of open branches and fees of working doctors only', () => {
    const progress = setupProgress({
      branches,
      hours: [{ branchId: 'a' }],
      doctors: [
        { staffId: 'x', active: true, profile: {} },
        { staffId: 'y', active: false, profile: null },
      ],
      schedules: [{ staffId: 'x', sessions: [{}] }],
      letterhead: null,
    });
    expect(progress).toEqual({
      clinic: true,
      hours: true,
      doctors: true,
      fees: true,
      schedule: true,
      letterhead: false,
    });
  });

  it('does not call an empty list done', () => {
    const progress = setupProgress({
      branches,
      hours: [],
      doctors: [],
      schedules: [],
      letterhead: {},
    });
    expect(progress).toMatchObject({ hours: false, doctors: false, fees: false, schedule: false });
  });
});
