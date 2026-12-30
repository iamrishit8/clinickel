import { describe, expect, it } from 'vitest';
import { checkBranchRemains, checkMember, checkOwnerRemains } from './rules.ts';

const owner = { roles: ['owner'] as const, registrationNumber: null, active: true };

describe('identity rules', () => {
  it('needs a registration number for a doctor only', () => {
    expect(() => checkMember(owner)).not.toThrow();
    expect(() => checkMember({ ...owner, roles: ['owner', 'doctor'] })).toThrow(
      expect.objectContaining({ code: 'validation_failed' }),
    );
  });

  it('keeps a working owner', () => {
    const gone = { ...owner, active: false };
    const demoted = { ...owner, roles: ['accountant'] as const };
    expect(() => checkOwnerRemains(owner, gone, 0)).toThrow();
    expect(() => checkOwnerRemains(owner, demoted, 0)).toThrow();
    expect(() => checkOwnerRemains(owner, gone, 1)).not.toThrow();
    expect(() => checkOwnerRemains(owner, owner, 0)).not.toThrow();
    // Not an owner before, so nothing is lost.
    expect(() => checkOwnerRemains(gone, demoted, 0)).not.toThrow();
  });

  it('keeps a branch open', () => {
    expect(() => checkBranchRemains(true, 0)).toThrow();
    expect(() => checkBranchRemains(true, 1)).not.toThrow();
    expect(() => checkBranchRemains(false, 0)).not.toThrow();
  });
});
