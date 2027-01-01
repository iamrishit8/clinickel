import type { ClinicalKind } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { clinicalStanding, sameClinicalName, type ClinicalFact } from './summary.ts';

let minute = 0;
const fact = (id: string, kind: ClinicalKind, ends: string | null = null): ClinicalFact => ({
  id,
  kind,
  name: kind === 'no_known_allergies' ? null : id,
  endsId: ends,
  endedReason: ends ? 'mistake' : null,
  recordedAt: new Date(Date.UTC(2027, 0, 1, 10, (minute += 1))),
});
const state = (...facts: ClinicalFact[]) => clinicalStanding(facts).allergyState;

describe('the clinical summary', () => {
  it('says nothing about allergies until someone has asked', () => {
    expect(state()).toBe('not_recorded');
    expect(state(fact('sugar', 'condition'))).toBe('not_recorded');
    expect(state(fact('n', 'no_known_allergies'))).toBe('none_known');
  });

  it('lets a listed allergy outweigh "none known", whichever came first', () => {
    expect(state(fact('p', 'allergy'), fact('n', 'no_known_allergies'))).toBe('listed');
    expect(state(fact('n', 'no_known_allergies'), fact('p', 'allergy'))).toBe('listed');
  });

  it('asks again once an allergy has been taken off since the last "none known"', () => {
    const none = fact('n', 'no_known_allergies');
    const added = fact('p', 'allergy');
    const ended = fact('x', 'allergy', 'p');
    expect(state(none, added, ended)).toBe('not_recorded');
    expect(state(none, added, ended, fact('n2', 'no_known_allergies'))).toBe('none_known');
  });

  it('takes an ended entry off its list and keeps it as ended, once', () => {
    const facts = [
      fact('metformin', 'medicine'),
      fact('asthma', 'condition'),
      fact('a', 'medicine', 'metformin'),
      fact('b', 'medicine', 'metformin'),
    ];
    const standing = clinicalStanding(facts);
    expect(standing.medicines).toEqual([]);
    expect(standing.conditions.map((one) => one.id)).toEqual(['asthma']);
    expect(standing.ended.map(({ entry, ending }) => [entry.id, ending.id])).toEqual([
      ['metformin', 'a'],
    ]);
  });

  it('compares names as read', () => {
    expect(sameClinicalName('  Penicillin  V', 'penicillin v')).toBe(true);
    expect(sameClinicalName('Penicillin', 'Penicillamine')).toBe(false);
  });
});
