import type { PrescriptionLine } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import {
  describeLine,
  lineProblems,
  readDuration,
  readFrequency,
  samePrescription,
} from './line.ts';

const line: PrescriptionLine = {
  id: 'a',
  brand: 'Demol',
  salts: [{ name: 'Paracetamol', strength: '500 mg' }],
  form: 'tablet',
  dose: '1 tablet',
  frequency: '1-0-1',
  food: 'after_food',
  duration: { count: 5, unit: 'days' },
  instructions: '',
};

describe('when a medicine is taken', () => {
  it.each([
    ['101', '1-0-1'],
    ['1 0 1', '1-0-1'],
    ['1-1-1-1', '1-1-1-1'],
    ['1/2-0-1/2', '½-0-½'],
    ['0.5 0 0.5', '½-0-½'],
    ['2+0+2', '2-0-2'],
    ['bd', 'BD'],
    ['B.D.', 'BD'],
    ['tid', 'TDS'],
    ['prn', 'SOS'],
    ['every 6 hours', 'every 6 hours'],
  ])('reads %s as %s', (typed, written) => {
    expect(readFrequency(typed)?.written).toBe(written);
  });

  it.each(['', '1', '10', '1-0', '0-0-0', '1-0-1-0-1', '500'])(
    'does not guess at "%s"',
    (typed) => {
      expect(readFrequency(typed)).toBeNull();
    },
  );
});

describe('how long it is taken', () => {
  it('reads figures as days unless a unit is said', () => {
    expect(readDuration('5')).toEqual({ count: 5, unit: 'days' });
    expect(readDuration('2w')).toEqual({ count: 2, unit: 'weeks' });
    expect(readDuration('1 Month')).toEqual({ count: 1, unit: 'months' });
    expect(readDuration('cont')).toBe('continue');
    expect(readDuration(' ')).toBeNull();
  });

  it.each(['0', '400', '13 months', 'five', '5 years'])('does not take "%s"', (typed) => {
    expect(readDuration(typed)).toBeUndefined();
  });
});

describe('what a line must say', () => {
  const problems = (change: Partial<PrescriptionLine>) => lineProblems({ ...line, ...change });

  it('needs when, and how much unless a pattern or an applied form says it', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ frequency: '' })).toEqual(['when_needed']);
    expect(problems({ frequency: '1-0' })).toEqual(['when_unclear']);
    expect(problems({ dose: '' })).toEqual([]);
    expect(problems({ dose: '', frequency: 'BD' })).toEqual(['dose_needed']);
    expect(problems({ dose: '', frequency: 'BD', form: 'cream' })).toEqual([]);
    expect(problems({ brand: null, salts: [] })).toContain('medicine_needed');
  });

  it('wants a unit for anything measured out, and for a typed name', () => {
    expect(problems({ form: 'syrup', dose: '5' })).toEqual(['dose_unit']);
    expect(problems({ form: 'syrup', dose: '5 ml' })).toEqual([]);
    expect(problems({ form: 'syrup', dose: '' })).toEqual(['dose_needed']);
    expect(problems({ form: null, salts: [], dose: '1' })).toEqual(['dose_unit']);
    expect(problems({ dose: '1' })).toEqual([]);
  });

  it('does not take the amount twice', () => {
    expect(problems({ frequency: '2-0-2' })).toEqual(['dose_twice']);
    expect(problems({ frequency: '2-0-2', dose: '' })).toEqual([]);
  });
});

describe('a prescription', () => {
  it('is the same whatever order its keys are stored in', () => {
    const reordered = Object.fromEntries(Object.entries(line).reverse()) as typeof line;
    const a = { items: [line], advice: '' };
    expect(samePrescription(a, { advice: '', items: [reordered] })).toBe(true);
    expect(samePrescription(a, { advice: '', items: [{ ...line, dose: '2' }] })).toBe(false);
  });

  it('is put in words for the log', () => {
    expect(describeLine(line)).toBe(
      'Demol (Paracetamol 500 mg) · 1 tablet · 1-0-1 · after food · 5 days',
    );
  });
});
