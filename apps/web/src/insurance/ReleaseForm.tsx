/** A doctor chooses what of the clinical record goes with a claim. */
import { MAX_DIAGNOSIS, type Claim, type ReleaseChoices } from '@clinickel/contracts';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { useAnswer } from '../patients/useAnswer.ts';
import { Check, SaveForm } from './SaveForm.tsx';

interface Props {
  claim: Claim;
  onSaved: () => void;
  onDiscard: () => void;
}

function Choose({ claim, choices, onSaved, onDiscard }: Props & { choices: ReleaseChoices }) {
  const { locale, t } = useI18n();
  const words = t.insurance;
  const [diagnosis, setDiagnosis] = useState(choices.diagnosis ?? '');
  const chosenOf = (all: { id: string; chosen: boolean }[]) =>
    all.filter((one) => one.chosen).map((one) => one.id);
  const [prescriptionIds, setPrescriptions] = useState(chosenOf(choices.prescriptions));
  const [certificateIds, setCertificates] = useState(chosenOf(choices.certificates));
  const toggle = (ids: string[], id: string, on: boolean) =>
    on ? [...ids, id] : ids.filter((one) => one !== id);
  const typed = diagnosis.trim();

  return (
    <SaveForm
      title={words.release}
      help={words.releaseHelp}
      confirm={words.saveRelease}
      path="/api/insurance/release"
      body={
        typed.length === 1
          ? undefined
          : { claimId: claim.id, diagnosis: typed || null, prescriptionIds, certificateIds }
      }
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <TextField
        label={words.diagnosis}
        autoComplete="off"
        maxLength={MAX_DIAGNOSIS}
        value={diagnosis}
        onChange={(event) => setDiagnosis(event.target.value)}
      />
      {choices.prescriptions.length + choices.certificates.length === 0 && (
        <p className="text-muted">{words.noPapers}</p>
      )}
      {choices.prescriptions.length > 0 && (
        <fieldset>
          <legend className="font-medium">{words.prescriptions}</legend>
          {choices.prescriptions.map((one) => (
            <Check
              key={one.id}
              label={[formatDate(locale, one.date), one.doctor, one.medicines.join(', ')].join(
                ' · ',
              )}
              checked={prescriptionIds.includes(one.id)}
              onChange={(on) => setPrescriptions(toggle(prescriptionIds, one.id, on))}
            />
          ))}
        </fieldset>
      )}
      {choices.certificates.length > 0 && (
        <fieldset>
          <legend className="font-medium">{words.certificates}</legend>
          {choices.certificates.map((one) => (
            <Check
              key={one.id}
              label={[t.certificates.kinds[one.kind], formatDate(locale, one.date)].join(' · ')}
              checked={certificateIds.includes(one.id)}
              onChange={(on) => setCertificates(toggle(certificateIds, one.id, on))}
            />
          ))}
        </fieldset>
      )}
    </SaveForm>
  );
}

export function ReleaseForm(props: Props) {
  const { t } = useI18n();
  const words = t.insurance;
  const { answer, problem } = useAnswer<ReleaseChoices>('/api/insurance/choices', {
    claimId: props.claim.id,
  });
  if (answer) return <Choose {...props} choices={answer} />;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className={problem ? 'text-warning' : 'text-muted'}>
        {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
      </p>
      <Button variant="quiet" onClick={props.onDiscard}>
        {t.billing.discard}
      </Button>
    </div>
  );
}
