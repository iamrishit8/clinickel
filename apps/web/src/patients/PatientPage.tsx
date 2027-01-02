import { PATIENT_LANGUAGES, type PatientProfile, type PatientSummary } from '@clinickel/contracts';
import {
  BILLING_PERMISSIONS,
  INSURANCE_PERMISSIONS,
  CERTIFICATE_PERMISSIONS,
  CLINICAL_PERMISSIONS,
  CONSENT_PERMISSIONS,
  PATIENT_PERMISSIONS as may,
  PRESCRIPTION_PERMISSIONS,
  VITALS_PERMISSIONS,
  type StaffRole,
} from '@clinickel/core';
import { formatDate, formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, DataView, Dialog, useToast, type DataState } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../auth/api.ts';
import { BillsSection } from '../billing/BillsSection.tsx';
import { CertificatesSection } from '../certificates/CertificatesSection.tsx';
import { InsuranceSection } from '../insurance/InsuranceSection.tsx';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { useOutbox } from '../device/outbox.ts';
import { withWaiting } from '../device/send.ts';
import { isPatientEntry } from '../device/store.ts';
import { device, type Kept } from '../device/store.ts';
import { hrefFor } from '../shell/routes.ts';
import { allows } from './allows.ts';
import { summaryLine } from './describe.ts';
import { ConsentSection } from './ConsentSection.tsx';
import { ClinicalSummary } from './ClinicalSummary.tsx';
import { CompareDialog, MergeOtherDialog } from './MergeDialog.tsx';
import { PatientForm } from './PatientForm.tsx';
import { PrescriptionWriter } from '../prescriptions/PrescriptionWriter.tsx';
import { PatientList } from './PatientList.tsx';
import { useAnswer } from './useAnswer.ts';
import { VisitNote } from './VisitNote.tsx';
import { VisitInk } from './ink/VisitInk.tsx';
import { PaperSection } from './paper/PaperSection.tsx';
import { VitalsSection } from '../vitals/VitalsSection.tsx';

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
  copy,
}: {
  profile: PatientProfile;
  roles: readonly StaffRole[];
  refresh: () => void;
  /** Set when this is the device's own copy, with what the copy holds. */
  copy?: 'full' | 'summary';
}) {
  const { locale, t } = useI18n();
  const words = t.patients;
  const { family, duplicates, merged } = profile;
  const { entries } = useOutbox();
  const patient = withWaiting(profile.patient, entries);
  const waiting = entries
    .filter(isPatientEntry)
    .filter((entry) => entry.body.patientId === patient.id);
  // Merging and separating need the hub.
  const mayMerge = !copy && allows(roles, may.merge);
  const phone = patient.phone.replace(/^\+91/, '');
  const [recordChanges, setRecordChanges] = useState(0);
  const [paperUses, setPaperUses] = useState(0);
  const [spokenAdds, setSpokenAdds] = useState(0);
  const [signings, setSignings] = useState(0);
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
        {waiting.some((entry) => entry.status === 'waiting') && (
          <p className="text-warning">{t.device.pendingHere}</p>
        )}
        {waiting.some((entry) => entry.status === 'refused') && (
          <p className="text-danger">{t.device.refusedHere}</p>
        )}
        {allows(roles, may.update) && (
          <FormDialog title={words.edit} label={words.edit} patient={patient} onSaved={refresh} />
        )}
      </div>

      {copy && allows(roles, CLINICAL_PERMISSIONS.readNotes) && (
        <p className="text-warning">{t.device.summaryUnchecked}</p>
      )}
      {!copy && allows(roles, CLINICAL_PERMISSIONS.readNotes) && (
        // Asked again when the records making up this person change.
        <ClinicalSummary
          key={`${patient.id} ${String(merged.length)}`}
          patient={patient}
          roles={roles}
          signings={signings}
          onChanged={() => setRecordChanges((count) => count + 1)}
        />
      )}

      {allows(roles, VITALS_PERMISSIONS.record) && (
        // Also on the device's own copy: what is measured waits here for the hub.
        <VitalsSection key={`vitals ${patient.id} ${String(merged.length)}`} patient={patient} />
      )}

      {allows(roles, CLINICAL_PERMISSIONS.writeNotes) && (
        // Also on the device's own copy: what is typed waits here for the hub.
        // Started again once a photographed page has been added to it.
        <VisitNote
          key={`note ${patient.id} ${String(paperUses)}`}
          patient={patient}
          records={merged.length}
          onPrescribed={() => setSpokenAdds((count) => count + 1)}
        />
      )}

      {allows(roles, CLINICAL_PERMISSIONS.writeNotes) && (
        <VisitInk key={`ink ${patient.id}`} patient={patient} records={merged.length} />
      )}

      {allows(roles, CLINICAL_PERMISSIONS.writeNotes) && (
        // Also on the device's own copy: a photo waits here for the hub.
        <PaperSection
          key={`paper ${patient.id} ${String(merged.length)}`}
          patient={patient}
          onUsed={() => setPaperUses((count) => count + 1)}
        />
      )}

      {allows(roles, PRESCRIPTION_PERMISSIONS.writePrescriptions) && (
        <PrescriptionWriter
          key={`prescription ${patient.id} ${String(paperUses)} ${String(spokenAdds)}`}
          patient={patient}
          records={merged.length}
          revision={recordChanges + merged.length}
          onSigned={() => setSignings((count) => count + 1)}
        />
      )}

      {allows(roles, CERTIFICATE_PERMISSIONS.issueCertificates) &&
        (copy ? (
          <p className="text-warning">{t.certificates.needsHub}</p>
        ) : (
          <CertificatesSection
            key={`certificates ${patient.id} ${String(merged.length)}`}
            patient={patient}
          />
        ))}

      {allows(roles, BILLING_PERMISSIONS.readBills) &&
        (copy ? (
          <p className="text-warning">{t.billing.needsHub}</p>
        ) : (
          <BillsSection
            key={`bills ${patient.id} ${String(merged.length)}`}
            patient={patient}
            roles={roles}
          />
        ))}

      {allows(roles, INSURANCE_PERMISSIONS.readClaims) &&
        (copy ? (
          <p className="text-warning">{t.insurance.needsHub}</p>
        ) : (
          <InsuranceSection
            key={`insurance ${patient.id} ${String(merged.length)}`}
            patient={patient}
            roles={roles}
          />
        ))}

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

      {copy === 'summary' && <p className="text-warning">{t.device.summaryOnly}</p>}
      <section className="flex flex-col gap-2">
        {copy !== 'summary' && <h2 className="text-heading">{words.family}</h2>}
        {copy === 'summary' ? null : family.length > 0 ? (
          <PatientList label={words.family} patients={family} />
        ) : (
          <p className="text-muted">{copy ? t.device.aloneWhenSaved : words.noFamily}</p>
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

      {copy && allows(roles, CONSENT_PERMISSIONS.read) && (
        <p className="text-warning">{t.device.consentUnchecked}</p>
      )}
      {!copy && allows(roles, CONSENT_PERMISSIONS.read) && (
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
                {!copy && allows(roles, may.unmerge) && (
                  <Separate patient={record} onDone={refresh} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {mayMerge && <MergeOtherDialog here={patient} onMerged={refresh} />}
    </div>
  );
}

/** The device's own copy of this record, looked for only while the hub cannot be reached. */
function useKept(patientId: string, wanted: boolean) {
  const { owner } = useOutbox();
  const [kept, setKept] = useState<Kept>();
  useEffect(() => {
    if (!wanted) return;
    void device
      .recent(owner)
      .then(async (records) => {
        const found = records.find((record) => record.patientId === patientId);
        setKept(found);
        if (found) await device.sawOffline(owner, [patientId]);
      })
      .catch(() => undefined);
  }, [owner, patientId, wanted]);
  return wanted ? kept : undefined;
}

export function PatientPage({
  patientId,
  roles,
}: {
  patientId: string;
  roles: readonly StaffRole[];
}) {
  const { locale, t } = useI18n();
  const words = t.patients;
  const { owner, sent } = useOutbox();
  const { answer, problem, refresh } = useAnswer<PatientProfile>('/api/patients/profile', {
    patientId,
  });
  const kept = useKept(patientId, problem === 'unreachable' && !answer);

  useEffect(() => {
    if (answer && !problem) void device.rememberProfile(owner, answer).catch(() => undefined);
    if (problem === 'refused') void device.forgetRecords().catch(() => undefined);
  }, [owner, answer, problem]);

  // Entries have reached the hub since this was read.
  const read = useRef(sent);
  useEffect(() => {
    if (read.current === sent) return;
    read.current = sent;
    refresh();
  }, [sent, refresh]);

  const why =
    problem === 'unreachable'
      ? t.access.unreachable
      : problem === 'refused'
        ? words.refused
        : undefined;
  const state: DataState<PatientProfile> = answer
    ? { status: 'ready', data: answer, ...(problem && { savedCopy: words.savedCopy }) }
    : kept
      ? {
          status: 'ready',
          data: kept.profile
            ? { ...kept.profile, patient: kept.summary }
            : { patient: kept.summary, family: [], duplicates: [], merged: [] },
          savedCopy: t.device.staleCopy(
            formatDateTime(locale, new Date((kept.profile && kept.profileAt) || kept.savedAt)),
          ),
        }
      : problem
        ? { status: 'error', title: words.loadFailed, ...(why && { description: why }) }
        : { status: 'loading' };
  const copy = !answer && kept ? (kept.profile ? 'full' : 'summary') : undefined;
  return (
    <div className="flex flex-col gap-4">
      <a href={hrefFor('patients')} className="min-h-control content-center self-start underline">
        {words.back}
      </a>
      <DataView state={state} isEmpty={() => false} empty={{ title: words.none }} onRetry={refresh}>
        {(profile) => (
          <Profile profile={profile} roles={roles} refresh={refresh} {...(copy && { copy })} />
        )}
      </DataView>
    </div>
  );
}
