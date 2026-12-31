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
  });
});

describe('densityFor', () => {
  it('follows the role unless a choice was made', () => {
    expect(densityFor(['doctor'], 'auto')).toBe('compact');
    expect(densityFor(['receptionist'], 'auto')).toBe('comfortable');
    expect(densityFor(['doctor'], 'comfortable')).toBe('comfortable');
  });
});
