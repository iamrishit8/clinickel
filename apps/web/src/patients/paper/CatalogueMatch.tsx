/**
 * What in the catalogue a medicine read from paper may be, and why that is not certain. Shown to
 * compare with the paper; nothing here is on a prescription.
 */
import type { MatchCandidate, MedicineMatching } from '@clinickel/contracts';
import { describeSalts } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';

function Candidate({ candidate: { medicine, times } }: { candidate: MatchCandidate }) {
  const { t } = useI18n();
  const salts = describeSalts(medicine.salts);
  return (
    <>
      <span className="ck-user-text font-medium">
        {medicine.brand ? `${medicine.brand} (${salts})` : salts}
      </span>
      <span className="text-muted">
        {' · '}
        {t.medicines.forms[medicine.form]}
        {times > 0 && ` · ${t.clinical.paper.match.prescribed(times)}`}
      </span>
    </>
  );
}

export function CatalogueMatch({ matching }: { matching: MedicineMatching }) {
  const { t } = useI18n();
  const words = t.clinical.paper.match;
  const { suggested, others, doubts, lookAlikes } = matching;
  return (
    <div role="group" aria-label={words.title} className="mt-1">
      <p>
        <span className="text-muted">{words.title}: </span>
        {suggested ? <Candidate candidate={suggested} /> : <span>{words.none}</span>}
      </p>
      {doubts.map((doubt) => (
        <p key={doubt} className="text-warning">
          {words.doubts[doubt]}
        </p>
      ))}
      {lookAlikes.length > 0 && (
        <p className="text-warning">
          {words.lookAlikes}: <span className="ck-user-text">{lookAlikes.join(', ')}</span>
        </p>
      )}
      {doubts.length > 0 && others.length > 0 && (
        <>
          <p className="text-muted">{words.others}</p>
          <ul aria-label={words.others}>
            {others.map((candidate) => (
              <li key={candidate.medicine.id}>
                <Candidate candidate={candidate} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
