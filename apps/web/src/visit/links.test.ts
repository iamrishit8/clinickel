import { describe, expect, it } from 'vitest';
import { certificateHref, bookingHref, pageFromHash, visitHref } from './links.ts';

const clinicId = '019b76da-a800-7000-8000-000000000001';
const other = '019b76da-a800-7000-8000-000000000002';

describe('public addresses', () => {
  it('are read back as they were written', () => {
    expect(pageFromHash(bookingHref(clinicId))).toEqual({
      page: 'book',
      clinicId,
      branchId: undefined,
    });
    expect(pageFromHash(bookingHref(clinicId, other))).toMatchObject({ branchId: other });
    expect(pageFromHash(visitHref(clinicId, other))).toEqual({
      page: 'visit',
      clinicId,
      visitId: other,
    });
  });

  it('open nothing when cut short or made up', () => {
    for (const hash of ['', '#/book/', `#/v/${clinicId}`, '#/book/not-an-id']) {
      expect(pageFromHash(hash).page).toBe('none');
    }
  });
});

describe('a certificate’s address', () => {
  it('is read back from what its code carries', () => {
    const clinicId = '01890000-0000-7000-8000-000000000001';
    const code = 'Ab3_-'.padEnd(22, 'x');
    expect(pageFromHash(certificateHref(clinicId, code))).toEqual({
      page: 'certificate',
      clinicId,
      code,
    });
    expect(pageFromHash(`#/c/${clinicId}/short`)).toEqual({ page: 'none' });
  });
});
