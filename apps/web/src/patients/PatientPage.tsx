import { PATIENT_LANGUAGES, type PatientProfile, type PatientSummary } from '@clinickel/contracts';
import { CONSENT_PERMISSIONS, PATIENT_PERMISSIONS as may, type StaffRole } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, DataView, Dialog, useToast, type DataState } from '@clinickel/ui';
import { useState } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { hrefFor } from '../shell/routes.ts';
import { allows } from './allows.ts';
import { summaryLine } from './describe.ts';
import { ConsentSection } from './ConsentSection.tsx';
import { CompareDialog, MergeOtherDialog } from './MergeDialog.tsx';
import { PatientForm } from './PatientForm.tsx';
import { PatientList } from './PatientList.tsx';
import { useAnswer } from './useAnswer.ts';

function FormDialog({
  title,
  label,
  patient,
  phone,
  onSaved,
}: {
  title: string;
  label: string;
  patient?: PatientSummary;
  phone?: string;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={title}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button className="self-start">{label}</Button>}
    >
      <PatientForm
        {...(patient && { patient })}
        {...(phone && { start: { phone } })}
        onDone={() => {
          setOpen(false);
          onSaved();
        }}
      />
    </Dialog>
  );
}

function Separate({ patient, onDone }: { patient: PatientSummary; onDone: () => void }) {
  const { t } = useI18n();
  const words = t.patients;
  const toast = useToast();
  const send = useRepeatablePost();
  async function separate() {
    try {
      await send('/api/patients/unmerge', { patientId: patient.id });
      toast.show({ tone: 'success', title: words.separated });
      onDone();
    } catch (thrown) {
      const lost = thrown instanceof ApiError && thrown.code === 'unreachable';
      toast.show({ tone: 'danger', title: lost ? words.notSaved : t.access.failed });
    }
  }
  return (
    <ConfirmDialog
      title={words.separateTitle}
      description={words.separateHelp(patient.fullName)}
      confirmLabel={words.separateConfirm}
      trigger={<Button>{words.separate(patient.fullName)}</Button>}
      onConfirm={() => void separate()}
    />
  );
}

function Profile({
  profile,
  roles,
  refresh,
}: {
  profile: PatientProfile;
  roles: readonly StaffRole[];
  refresh: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.patients;
  const { patient, family, duplicates, merged } = profile;
  const mayMerge = allows(roles, may.merge);
  const phone = patient.phone.replace(/^\+91/, '');
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="ck-user-text text-heading">{patient.fullName}</h2>
        <p>{summaryLine(locale, t, patient)}</p>
        <p className="text-muted">
          {patient.dateOfBirth && !patient.dateOfBirthEstimated && (
            <>{words.born(formatDate(locale, patient.dateOfBirth))} · </>
          )}
          {words.language}:{' '}
          <span lang={patient.preferredLanguage}>
            {PATIENT_LANGUAGES[patient.preferredLanguage]}
          </span>
        </p>
        {allows(roles, may.update) && (
          <FormDialog title={words.edit} label={words.edit} patient={patient} onSaved={refresh} />
        )}
      </div>

      {duplicates.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-heading">{words.duplicates}</h2>
          {!mayMerge && <p className="text-muted">{words.askToMerge}</p>}
          <PatientList label={words.duplicates} patients={duplicates.map((one) => one.patient)}>
            {(other) => (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-warning">
                  {duplicates.find((one) => one.patient.id === other.id)?.strength === 'likely'
                    ? words.likely
                    : words.possible}
                </span>
                {mayMerge && <CompareDialog here={patient} other={other} onMerged={refresh} />}
              </div>
            )}
          </PatientList>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-heading">{words.family}</h2>
        {family.length > 0 ? (
          <PatientList label={words.family} patients={family} />
        ) : (
          <p className="text-muted">{words.noFamily}</p>
        )}
        {allows(roles, may.register) && (
          <FormDialog
            title={words.addFamily}
            label={words.addFamily}
            phone={phone}
            onSaved={refresh}
          />
        )}
      </section>

      {allows(roles, CONSENT_PERMISSIONS.read) && (
        // Asked again when the age or the records making up this person change.
        <ConsentSection
          key={`${patient.id} ${patient.dateOfBirth ?? ''} ${String(merged.length)}`}
          patient={patient}
          roles={roles}
        />
      )}

      {merged.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-heading">{words.merged}</h2>
          <ul aria-label={words.merged} className="flex flex-col gap-2">
            {merged.map((record) => (
              <li
                key={record.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
              >
                <span className="flex flex-col">
                  <span className="ck-user-text">{record.fullName}</span>
                  <span className="text-muted">{summaryLine(locale, t, record)}</span>
                </span>
                {allows(roles, may.unmerge) && <Separate patient={record} onDone={refresh} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {mayMerge && <MergeOtherDialog here={patient} onMerged={refresh} />}
    </div>
  );
}

export function PatientPage({
  patientId,
  roles,
}: {
  patientId: string;
  roles: readonly StaffRole[];
}) {
  const { t } = useI18n();
  const words = t.patients;
  const { answer, problem, refresh } = useAnswer<PatientProfile>('/api/patients/profile', {
    patientId,
  });
  const why =
    problem === 'unreachable'
      ? t.access.unreachable
      : problem === 'refused'
        ? words.refused
        : undefined;
  const state: DataState<PatientProfile> = answer
    ? { status: 'ready', data: answer, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? { status: 'error', title: words.loadFailed, ...(why && { description: why }) }
      : { status: 'loading' };
  return (
    <div className="flex flex-col gap-4">
      <a href={hrefFor('patients')} className="min-h-control content-center self-start underline">
        {words.back}
      </a>
      <DataView state={state} isEmpty={() => false} empty={{ title: words.none }} onRetry={refresh}>
        {(profile) => <Profile profile={profile} roles={roles} refresh={refresh} />}
      </DataView>
    </div>
  );
}
