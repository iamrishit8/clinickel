/**
 * What stands in a patient's clinical summary. Entries are only ever added: ending one adds
 * another that names it, so the list that stands is worked out from all of them.
 */
import {
  CLINICAL_KINDS,
  END_REASONS,
  type AllergyState,
  type ClinicalKind,
  type EndReason,
  type ListedKind,
} from '@clinickel/contracts';

export { CLINICAL_KINDS, END_REASONS };

export interface ClinicalFact {
  id: string;
  kind: ClinicalKind;
  name: string | null;
  /** The entry this one ends. */
  endsId: string | null;
  endedReason: EndReason | null;
  recordedAt: Date;
}

export interface Ended<Fact> {
  entry: Fact;
  ending: Fact;
}

/**
 * `facts` are all of one person's, oldest first. An allergy on the list always outweighs a
 * statement that there are none. Such a statement stands only while no allergy has been added
 * or ended since it was made.
 */
export function clinicalStanding<Fact extends ClinicalFact>(facts: readonly Fact[]) {
  const endings = new Map<string, Fact>();
  for (const fact of facts) {
    // Two servers may each have ended one entry: the first is the one shown.
    if (fact.endsId && !endings.has(fact.endsId)) endings.set(fact.endsId, fact);
  }
  const added = facts.filter((fact) => fact.endsId === null);
  const active = (kind: ListedKind) =>
    added.filter((fact) => fact.kind === kind && !endings.has(fact.id));
  const ended: Ended<Fact>[] = added
    .flatMap((entry) => {
      const ending = endings.get(entry.id);
      return ending ? [{ entry, ending }] : [];
    })
    .sort((a, b) => b.ending.recordedAt.getTime() - a.ending.recordedAt.getTime());

  const allergies = active('allergy');
  const lastOf = (kind: ClinicalKind) => facts.findLast((fact) => fact.kind === kind);
  const none = lastOf('no_known_allergies');
  const changed = lastOf('allergy');
  const noneStands = none && (!changed || none.recordedAt > changed.recordedAt);
  const state: AllergyState =
    allergies.length > 0 ? 'listed' : noneStands ? 'none_known' : 'not_recorded';
  return {
    allergyState: state,
    noKnownAllergies: state === 'none_known' ? (none ?? null) : null,
    allergies,
    medicines: active('medicine'),
    conditions: active('condition'),
    ended,
  };
}

/** Names that a person would read as the same. */
export const sameClinicalName = (a: string, b: string) => {
  const plain = (text: string) => text.normalize('NFC').toLowerCase().split(/\s+/).join(' ').trim();
  return plain(a) === plain(b);
};
