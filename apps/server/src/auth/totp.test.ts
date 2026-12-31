import { describe, expect, it } from 'vitest';
import { base32, matchTotp, totpCode, totpStep } from './totp.ts';

// The key and times of RFC 6238, appendix B (SHA-1), cut to six digits.
const secret = base32(Buffer.from('12345678901234567890'));
const at = (seconds: number) => new Date(seconds * 1000);

describe('authenticator codes', () => {
  it('match the standard’s examples', () => {
    expect(totpCode(secret, totpStep(at(59)))).toBe('287082');
    expect(totpCode(secret, totpStep(at(1111111109)))).toBe('081804');
    expect(totpCode(secret, totpStep(at(2000000000)))).toBe('279037');
  });

  it('allow a clock one step out, and refuse two', () => {
    const code = totpCode(secret, totpStep(at(59)));
    expect(matchTotp(secret, code, at(89), null)).toBe(1);
    expect(matchTotp(secret, code, at(119), null)).toBeUndefined();
  });

  it('work once', () => {
    expect(matchTotp(secret, '287082', at(59), 1)).toBeUndefined();
  });
});
