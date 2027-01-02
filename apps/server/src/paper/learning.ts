/** What the asking doctor's earlier reviews of photographed pages say about their writing. */
import { ageOn, learnFrom, USUAL_DOSE_AGE, type Learnt } from '@clinickel/core';
import { pastPageReviews, type TenantTx } from '@clinickel/db';

/** As many of a doctor's latest pages as are learnt from. */
const PAGES = 200;

export async function learntBy(tx: TenantTx, staffId: string): Promise<Learnt> {
  const past = await pastPageReviews(tx, staffId, PAGES);
  return learnFrom(
    past.flatMap(({ date, draft, review, dateOfBirth }) =>
      draft && review
        ? [
            {
              draft,
              review,
              adult: dateOfBirth !== null && ageOn(dateOfBirth, date) >= USUAL_DOSE_AGE,
            },
          ]
        : [],
    ),
  );
}
