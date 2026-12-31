import { describe, expect, it } from 'vitest';
import { applyEdit } from './edit.ts';

const seen = { fullName: 'A', phone: '1', dateOfBirth: '1980-01-01', dateOfBirthEstimated: true };

describe('saving an edit', () => {
  it('writes what was changed and keeps what someone else changed meanwhile', () => {
    const next = applyEdit(seen, { ...seen, fullName: 'B' }, { ...seen, phone: '2' });
    expect(next).toEqual({ ...seen, fullName: 'B', phone: '2' });
  });

  it('refuses when both changed one field differently', () => {
    expect(applyEdit(seen, { ...seen, phone: '2' }, { ...seen, phone: '3' })).toBeUndefined();
  });

  it('accepts the same change made twice', () => {
    const changed = { ...seen, phone: '2' };
    expect(applyEdit(seen, changed, changed)).toEqual(changed);
  });

  it('treats a date of birth and whether it is estimated as one', () => {
    const sent = { ...seen, dateOfBirthEstimated: false };
    expect(applyEdit(seen, sent, { ...seen, dateOfBirth: '1981-01-01' })).toBeUndefined();
  });
});
