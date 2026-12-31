/**
 * What a patient has agreed to, on their page. Read from the hub and not stored on the device:
 * until it has answered, nothing here says that anything was agreed.
 */
import {
  PATIENT_LANGUAGES,
  type ConsentEntry,
  type ConsentOverview,
  type ConsentState,
  type PatientSummary,
} from '@clinickel/contracts';
import { CONSENT_PERMISSIONS as may, type ConsentPurpose, type StaffRole } from '@clinickel/core';
import { formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, Dialog, type DataState } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from './allows.ts';
import { ConsentForm } from './ConsentForm.tsx';
import { useAnswer } from './useAnswer.ts';

const STATE_TONES: Record<ConsentState, string> = {
  not_recorded: 'text-muted',
  given: 'text-success',
  withdrawn: 'text-warning',
  renew: 'text-warning',
};

function DecisionDialog({
  decision,
  purpose,
  patient,
  age,
  onSaved,
}: {
  decision: 'given' | 'withdrawn';
  purpose: ConsentPurpose;
  patient: PatientSummary;
  age: ConsentOverview['age'];
  onSaved: () => void;
}) {
  const words = useI18n().t.consent;
  const [open, setOpen] = useState(false);
  const name = words.purposes[purpose];
  const giving = decision === 'given';
  return (
    <Dialog
      title={giving ? words.recordFor(name) : words.withdrawFor(name)}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button aria-label={giving ? words.recordFor(name) : words.withdrawFor(name)}>
          {giving ? words.record : words.withdraw}
        </Button>
      }
    >
      <ConsentForm
        decision={decision}
        purpose={purpose}
        patient={patient}
        age={age}
        onDone={() => {
          setOpen(false);
          onSaved();
        }}
      />
    </Dialog>
  );
}

function History({ entries }: { entries: ConsentEntry[] }) {
  const { locale, t } = useI18n();
  const words = t.consent;
  return (
    <details>
      <summary className="min-h-control cursor-pointer content-center underline">
        {words.history}
      </summary>
      <ul aria-label={words.history} className="flex flex-col gap-2">
        {entries.map((entry) => (
          <li key={entry.id} className="rounded-lg border border-border bg-surface px-3 py-2">
            <p className="font-medium">
              {words.purposes[entry.purpose]} · {words.decisions[entry.decision]}
            </p>
            <p className="ck-user-text text-muted">
              {[
                formatDateTime(locale, new Date(entry.recordedAt)),
                words.toldIn(PATIENT_LANGUAGES[entry.language]),
                words.methods[entry.method],
                entry.notice && words.version(entry.notice.version),
                entry.guardian &&
                  words.by(entry.guardian.name, words.relations[entry.guardian.relation]),
                entry.recordedBy && words.recordedBy(entry.recordedBy),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ConsentSection({
  patient,
  roles,
}: {
  patient: PatientSummary;
  roles: readonly StaffRole[];
}) {
  const { t } = useI18n();
  const words = t.consent;
  const { answer, problem, refresh } = useAnswer<ConsentOverview>('/api/consent/overview', {
    patientId: patient.id,
  });
  const state: DataState<ConsentOverview> = answer
    ? { status: 'ready', data: answer, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? {
          status: 'error',
          title: words.loadFailed,
          ...(problem === 'unreachable' && { description: t.access.unreachable }),
        }
      : { status: 'loading' };

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-heading">{words.title}</h2>
      <DataView
        state={state}
        isEmpty={() => false}
        empty={{ title: words.states.not_recorded }}
        onRetry={refresh}
      >
        {({ age, purposes, history }) => (
          <div className="flex flex-col gap-2">
            {age === 'minor' && <p>{words.minor}</p>}
            {age === 'unknown' && <p className="text-warning">{words.ageUnknown}</p>}
            <ul aria-label={words.title} className="flex flex-col gap-2">
              {purposes.map(({ purpose, state: standing }) => (
                <li
                  key={purpose}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                >
                  <span className="flex flex-col">
                    <span>{words.purposes[purpose]}</span>
                    <span className={STATE_TONES[standing]}>{words.states[standing]}</span>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    {standing !== 'given' && age !== 'unknown' && allows(roles, may.record) && (
                      <DecisionDialog
                        decision="given"
                        purpose={purpose}
                        patient={patient}
                        age={age}
                        onSaved={refresh}
                      />
                    )}
                    {(standing === 'given' || standing === 'renew') &&
                      allows(roles, may.withdraw) && (
                        <DecisionDialog
                          decision="withdrawn"
                          purpose={purpose}
                          patient={patient}
                          age={age}
                          onSaved={refresh}
                        />
                      )}
                  </span>
                </li>
              ))}
            </ul>
            {history.length > 0 && <History entries={history} />}
          </div>
        )}
      </DataView>
    </section>
  );
}
