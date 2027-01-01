import { describe, expect, it } from 'vitest';
import { emptyNote, noteChanges, noteStillOpen, rebaseNote } from './notes.ts';

const note = (parts: Partial<ReturnType<typeof emptyNote>>) => ({ ...emptyNote(), ...parts });

describe('visit notes', () => {
  it('writes only what the doctor changed', () => {
    const current = note({ complaints: 'Fever', plan: 'Rest' });
    const seen = note({ complaints: 'Fever' });
    const next = note({ complaints: 'Fever, cough' });
    expect(noteChanges(current, seen, next)).toEqual({ changed: ['complaints'], conflicts: [] });
  });

  it('names what someone else changed meanwhile', () => {
    const current = note({ plan: 'Rest' });
    expect(noteChanges(current, emptyNote(), note({ plan: 'Fluids' })).conflicts).toEqual(['plan']);
  });

  it('accepts a change that is already saved', () => {
    const current = note({ plan: 'Rest' });
    expect(noteChanges(current, emptyNote(), current)).toEqual({ changed: [], conflicts: [] });
  });

  it('keeps saved sections the doctor left alone', () => {
    const base = note({ complaints: 'Fever' });
    const text = note({ complaints: 'Fever', plan: 'Rest' });
    const saved = note({ complaints: 'Fever, cough', plan: 'Fluids' });
    expect(rebaseNote(base, text, saved)).toEqual(
      note({ complaints: 'Fever, cough', plan: 'Rest' }),
    );
  });

  it('is open on the day of the visit and the next', () => {
    expect(noteStillOpen('2026-12-31', '2026-12-31')).toBe(true);
    expect(noteStillOpen('2026-12-31', '2027-01-01')).toBe(true);
    expect(noteStillOpen('2026-12-30', '2027-01-01')).toBe(false);
    expect(noteStillOpen('2027-01-02', '2027-01-01')).toBe(false);
  });
});
