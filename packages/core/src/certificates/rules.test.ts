import type { CertificateContent } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { certificateProblem, restDays } from './rules.ts';

const today = '2027-03-15';
const rest = (restFrom: string, restTo: string): CertificateContent => ({
  kind: 'medical',
  illness: 'Viral fever',
  restFrom,
  restTo,
  remarks: '',
});

describe('certificate dates', () => {
  it('counts both the first and the last day of rest', () => {
    expect(restDays(today, today)).toBe(1);
    expect(restDays('2027-02-27', '2027-03-01')).toBe(3);
  });

  it('refuses a rest that ends before it starts or runs too long', () => {
    expect(certificateProblem(rest(today, today), today)).toBeUndefined();
    expect(certificateProblem(rest(today, '2027-03-14'), today)).toBe('endsBeforeStart');
    expect(certificateProblem(rest(today, '2027-09-10'), today)).toBeUndefined();
    expect(certificateProblem(rest(today, '2027-09-11'), today)).toBe('restTooLong');
  });

  it('allows only a month of back-dating or dating ahead', () => {
    expect(certificateProblem(rest('2027-02-13', today), today)).toBeUndefined();
    expect(certificateProblem(rest('2027-02-12', today), today)).toBe('tooEarly');
    const fit = (fitFrom: string): CertificateContent => ({
      kind: 'fitness',
      purpose: 'To resume work',
      fitFrom,
      findings: '',
      remarks: '',
    });
    expect(certificateProblem(fit('2027-04-14'), today)).toBeUndefined();
    expect(certificateProblem(fit('2027-04-15'), today)).toBe('tooLate');
  });
});
