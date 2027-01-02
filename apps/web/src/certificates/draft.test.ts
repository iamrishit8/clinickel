import { describe, expect, it } from 'vitest';
import { blankDraft, contentOf } from './draft.ts';

const today = '2027-03-15';

describe('a certificate being typed', () => {
  it('asks for the boxes that are needed', () => {
    expect(contentOf('medical', blankDraft(today), today)).toEqual({ problem: 'fill' });
    const cleared = { ...blankDraft(today), illness: 'Fever', restTo: '' };
    expect(contentOf('medical', cleared, today)).toEqual({ problem: 'fill' });
  });

  it('holds only what its kind prints', () => {
    const draft = { ...blankDraft(today), illness: 'Fever', reason: 'left from a referral' };
    expect(contentOf('medical', draft, today)).toEqual({
      content: { kind: 'medical', illness: 'Fever', restFrom: today, restTo: today, remarks: '' },
    });
  });

  it('says what is wrong with the dates', () => {
    const draft = { ...blankDraft(today), illness: 'Fever', restTo: '2027-03-01' };
    expect(contentOf('medical', draft, today)).toEqual({ problem: 'endsBeforeStart' });
  });
});
