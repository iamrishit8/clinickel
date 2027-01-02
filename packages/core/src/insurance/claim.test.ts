import { describe, expect, it } from 'vitest';
import { CLAIM_STATUSES } from '@clinickel/contracts';
import { holdsBills, needsClaimNote, nextStatuses, policyCover } from './claim.ts';

describe('claim status', () => {
  it('goes only where it can', () => {
    expect(nextStatuses('prepared')).toEqual(['submitted', 'withdrawn']);
    expect(nextStatuses('paid')).toEqual(['approved']);
    for (const status of CLAIM_STATUSES) expect(nextStatuses(status)).not.toContain(status);
  });

  it('asks why for a query, a refusal and a correction', () => {
    expect(needsClaimNote('submitted', 'query')).toBe(true);
    expect(needsClaimNote('submitted', 'rejected')).toBe(true);
    expect(needsClaimNote('paid', 'approved')).toBe(true);
    expect(needsClaimNote('withdrawn', 'prepared')).toBe(true);
    expect(needsClaimNote('prepared', 'submitted')).toBe(false);
  });

  it('frees the bills once refused or withdrawn', () => {
    expect(CLAIM_STATUSES.filter((one) => !holdsBills(one))).toEqual(['rejected', 'withdrawn']);
  });
});

describe('policy dates', () => {
  const policy = { validFrom: '2026-04-01', validTo: '2027-03-31' };

  it('says whether a bill falls inside them', () => {
    expect(policyCover(policy, '2026-04-01')).toBe('inside');
    expect(policyCover(policy, '2027-04-01')).toBe('outside');
    expect(policyCover(policy, '2026-03-31')).toBe('outside');
  });

  it('does not claim a check without both dates', () => {
    expect(policyCover({ validFrom: null, validTo: null }, '2027-01-02')).toBe('not_checked');
    expect(policyCover({ validFrom: null, validTo: '2027-03-31' }, '2027-01-02')).toBe(
      'not_checked',
    );
    expect(policyCover({ validFrom: null, validTo: '2026-03-31' }, '2027-01-02')).toBe('outside');
  });
});
