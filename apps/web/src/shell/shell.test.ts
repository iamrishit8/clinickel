import { describe, expect, it } from 'vitest';
import { densityFor } from './preferences.ts';
import { sectionFromHash } from './routes.ts';

describe('sectionFromHash', () => {
  it('reads the section, with no address meaning the start page', () => {
    expect(sectionFromHash('#/billing')).toBe('billing');
    expect(sectionFromHash('')).toBe('today');
    expect(sectionFromHash('#/')).toBe('today');
  });

  it('does not guess at an unknown address', () => {
    expect(sectionFromHash('#/nothing')).toBeUndefined();
    expect(sectionFromHash('#/patients/019b76da-a800-7000-8000-000000000001')).toBe('patients');
    expect(sectionFromHash('#/patients/nobody')).toBeUndefined();
  });
});

describe('densityFor', () => {
  it('follows the role unless a choice was made', () => {
    expect(densityFor(['doctor'], 'auto')).toBe('compact');
    expect(densityFor(['receptionist'], 'auto')).toBe('comfortable');
    expect(densityFor(['doctor'], 'comfortable')).toBe('comfortable');
  });
});
