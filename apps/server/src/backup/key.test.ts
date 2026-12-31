import { describe, expect, it } from 'vitest';
import { newRecoveryCode, parseRecoveryCode } from './key.ts';

describe('the recovery code', () => {
  it('is read back however it is typed', () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
    const typed = code.toLowerCase().replaceAll('-', ' ');
    expect(parseRecoveryCode(typed)).toEqual(parseRecoveryCode(code));
  });

  it('is refused when short or mistyped', () => {
    expect(parseRecoveryCode(newRecoveryCode().slice(1))).toBeUndefined();
    expect(parseRecoveryCode(`1${newRecoveryCode().slice(1)}`)).toBeUndefined();
  });
});
