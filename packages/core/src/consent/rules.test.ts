import { describe, expect, it } from 'vitest';
import { CONSENT_NOTICES, NOTICE_VERSION } from './notices.ts';
import { ageGroup, consentState, refusesDecider, type PastDecision } from './rules.ts';

const today = '2026-12-31';

/** FNV-1a: enough to notice an edit, and `core` may not use Node. */
const fingerprint = (text: string) =>
  [...text].reduce(
    (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0,
    0x811c9dc5,
  );
const made = (
  decision: PastDecision['decision'],
  on: string,
  byGuardian = false,
): PastDecision => ({
  id: on,
  purpose: 'care',
  decision,
  byGuardian,
  recordedAt: new Date(`${on}T06:00:00Z`),
});

describe('who may decide', () => {
  it('takes a person to be an adult on their 18th birthday', () => {
    expect(ageGroup('2009-01-01', today)).toBe('minor');
    expect(ageGroup('2008-12-31', today)).toBe('adult');
    expect(ageGroup(null, today)).toBe('unknown');
  });

  it('asks a parent or guardian for a child', () => {
    expect(refusesDecider('minor', 'given', null)).toBe('guardian_needed');
    expect(refusesDecider('minor', 'withdrawn', null)).toBe('guardian_needed');
    expect(refusesDecider('minor', 'given', 'mother')).toBeUndefined();
  });

  it('lets an adult decide, or their lawful guardian only', () => {
    expect(refusesDecider('adult', 'given', null)).toBeUndefined();
    expect(refusesDecider('adult', 'given', 'father')).toBe('legal_guardian_only');
    expect(refusesDecider('adult', 'given', 'legal_guardian')).toBeUndefined();
  });

  it('needs an age before anything is agreed, and none to stop', () => {
    expect(refusesDecider('unknown', 'given', null)).toBe('age_unknown');
    expect(refusesDecider('unknown', 'withdrawn', null)).toBeUndefined();
  });
});

describe('where a purpose stands', () => {
  const state = (decisions: PastDecision[], dateOfBirth: string | null = '1980-05-05') =>
    consentState(decisions, 'care', dateOfBirth, today);

  it('is not recorded until something is, for that purpose', () => {
    expect(state([])).toBe('not_recorded');
    expect(consentState([made('given', '2026-01-01')], 'messages', null, today)).toBe(
      'not_recorded',
    );
  });

  it('follows the latest decision, however they are listed', () => {
    const given = made('given', '2026-01-01');
    const withdrawn = made('withdrawn', '2026-02-01');
    expect(state([withdrawn, given])).toBe('withdrawn');
    expect(state([given, withdrawn, made('given', '2026-03-01')])).toBe('given');
  });

  it('is asked again when a child grows up', () => {
    const byParent = made('given', '2020-01-01', true);
    expect(state([byParent], '2012-06-06')).toBe('given');
    expect(state([byParent], '2008-06-06')).toBe('renew');
    // Agreed by a guardian for someone already grown: it stands.
    expect(state([made('given', '2026-01-01', true)], '2000-01-01')).toBe('given');
  });

  it('is asked again when a patient who agreed turns out to be a child', () => {
    expect(state([made('given', '2026-01-01')], '2015-01-01')).toBe('renew');
  });
});

describe('released wording', () => {
  it('is never edited', () => {
    // A failure here means wording changed: add a version instead, and its hash below.
    const prints = Object.values(CONSENT_NOTICES).map((wording) =>
      fingerprint(JSON.stringify(wording)),
    );
    expect(prints).toEqual([3377402439]);
    expect(CONSENT_NOTICES[NOTICE_VERSION]).toBeDefined();
  });
});
