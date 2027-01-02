/** What in the catalogue each medicine of a draft may be, worked out each time it is shown. */
import type { MedicineMatching, PaperDraft } from '@clinickel/contracts';
import {
  ageOn,
  applyLearnt,
  createNameIndex,
  matchMedicine,
  medicineKey,
  todayInIndia,
  USUAL_DOSE_AGE,
  usualMedicines,
  type Actor,
} from '@clinickel/core';
import type { TenantTx } from '@clinickel/db';
import { staffOf } from '../pipeline/command.ts';
import { own } from '../prescribing/medicines.ts';
import type { ReferenceFor } from '../prescribing/reference.ts';
import { pastPrescriptions } from '../prescribing/templates.ts';
import { learntBy } from './learning.ts';

export interface Matcher {
  databaseSearched: boolean;
  match(draft: PaperDraft): MedicineMatching[];
  /** What to fill in instead of what was read. */
  fill(draft: PaperDraft): Record<string, string>;
}

/** For the asking doctor, whose habits hint, and this patient. */
export async function matcherFor(
  tx: TenantTx,
  actor: Actor,
  referenceFor: ReferenceFor,
  patient: { dateOfBirth: string | null },
): Promise<Matcher> {
  const reference = await referenceFor(actor).catch(() => null);
  const catalogues = [createNameIndex(await own(tx))];
  if (reference) catalogues.push(reference.names);
  const past = await pastPrescriptions(tx, staffOf(actor).staffId);
  // Only what was written for adults says anything about an adult.
  const prescribed = new Map(
    usualMedicines(past.filter((one) => one.adult)).map(({ brand, salts, form, times }) => [
      medicineKey({ brand, salts, form }),
      times,
    ]),
  );
  const { dateOfBirth } = patient;
  const adult =
    dateOfBirth !== null && ageOn(dateOfBirth, todayInIndia(new Date())) >= USUAL_DOSE_AGE;
  const learnt = await learntBy(tx, staffOf(actor).staffId);
  const context = { catalogues, prescribed, adult, learnt: learnt.medicines };
  return {
    databaseSearched: reference !== null,
    match: (draft) => draft.medicines.map((line) => matchMedicine(line, context)),
    fill: (draft) => applyLearnt(draft, learnt),
  };
}
