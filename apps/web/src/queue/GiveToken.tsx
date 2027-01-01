/**
 * For someone at the desk: find them, or register them, and give them a token. With the hub out of
 * reach, patients recently shown here and those registered here meanwhile can still be chosen.
 */
import type {
  ClinicSetup,
  PatientProfile,
  PatientSearchResult,
  PatientSummary,
} from '@clinickel/contracts';
import { PATIENT_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, SelectField, TextField } from '@clinickel/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { useOutbox } from '../device/outbox.ts';
import { searchKept } from '../device/search.ts';
import { device, isPatientEntry } from '../device/store.ts';
import { allows } from '../patients/allows.ts';
import { detailsOf } from '../patients/details.ts';
import { PatientForm } from '../patients/PatientForm.tsx';
import { PatientList } from '../patients/PatientList.tsx';
import { useAnswer } from '../patients/useAnswer.ts';
import type { useCheckIn } from './useCheckIn.ts';

type Doctor = ClinicSetup['doctors'][number];

/** Registered on this device and not yet sent, then the copies kept here. */
function useKept(search: string, wanted: boolean) {
  const { owner, entries } = useOutbox();
  const [found, setFound] = useState<PatientSummary[]>([]);
  const registered: PatientSummary[] = entries
    .filter(isPatientEntry)
    .filter((entry) => entry.status === 'waiting')
    .flatMap(({ body, madeAt }) =>
      body.newPatientId
        ? [
            {
              ...detailsOf(body),
              id: body.newPatientId,
              registeredAt: new Date(madeAt).toISOString(),
            },
          ]
        : [],
    );
  useEffect(() => {
    if (!wanted) return;
    void device
      .recent(owner)
      .then(async (records) => {
        const shown = searchKept(
          records.map((record) => record.summary),
          search,
        ).slice(0, 20);
        setFound(shown);
        await device.sawOffline(
          owner,
          shown.map((patient) => patient.id),
        );
      })
      .catch(() => setFound([]));
  }, [owner, search, wanted]);
  return wanted ? [...searchKept(registered, search), ...found] : [];
}

function FindPatient({
  roles,
  onPicked,
}: {
  roles: readonly StaffRole[];
  onPicked: (patientId: string, patient?: PatientSummary) => void;
}) {
  const { t } = useI18n();
  const words = t.tokens;
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [registering, setRegistering] = useState(false);
  const { answer, problem, refresh } = useAnswer<PatientSearchResult>(
    '/api/patients/search',
    search.length >= 2 ? { search } : undefined,
  );
  const away = problem === 'unreachable';
  const kept = useKept(search, away && search.length >= 2);
  const patients = away ? kept : answer?.patients;

  const { owner } = useOutbox();
  useEffect(() => {
    if (answer && !problem) void device.remember(owner, answer.patients).catch(() => undefined);
  }, [owner, answer, problem]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim() === search) refresh();
    else setSearch(text.trim());
  }

  return (
    <div className="flex flex-col gap-3">
      <form role="search" className="flex flex-col gap-2" onSubmit={submit}>
        <TextField
          label={words.findPatient}
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary">
            {t.patients.search}
          </Button>
          {allows(roles, PATIENT_PERMISSIONS.register) && (
            <Dialog
              title={t.patients.register}
              open={registering}
              onOpenChange={setRegistering}
              trigger={<Button>{t.patients.register}</Button>}
            >
              <PatientForm
                start={/^[\d\s+-]*$/.test(search) ? { phone: search } : { fullName: search }}
                onDone={() => setRegistering(false)}
                onPicked={(patientId) => {
                  setRegistering(false);
                  onPicked(patientId);
                }}
              />
            </Dialog>
          )}
        </div>
      </form>
      {away && <p className="text-warning">{words.needsHub}</p>}
      {problem && !away && (
        <p role="alert" className="text-warning">
          {t.patients.loadFailed}
        </p>
      )}
      {patients &&
        search.length >= 2 &&
        (patients.length === 0 ? (
          <p role="status" className="text-muted">
            {t.patients.none}
          </p>
        ) : (
          <PatientList label={t.patients.results} patients={patients}>
            {(patient) => (
              <Button
                aria-label={t.appointments.chooseNamed(patient.fullName)}
                onClick={() => onPicked(patient.id, patient)}
              >
                {t.appointments.choose}
              </Button>
            )}
          </PatientList>
        ))}
      {!away && answer?.more && <p className="text-muted">{t.patients.more}</p>}
    </div>
  );
}

export function GiveToken({
  roles,
  doctors,
  preferred,
  checkIn,
}: {
  roles: readonly StaffRole[];
  doctors: readonly Doctor[];
  /** The doctor whose queue is being looked at. */
  preferred: string;
  checkIn: ReturnType<typeof useCheckIn>;
}) {
  const { t } = useI18n();
  const words = t.tokens;
  const [picked, setPicked] = useState<{ id: string; patient?: PatientSummary }>();
  const [chosen, setChosen] = useState('');
  // Someone just registered is known only by ID until read.
  const profile = useAnswer<PatientProfile>(
    '/api/patients/profile',
    picked && !picked.patient ? { patientId: picked.id } : undefined,
  );
  const patient = picked?.patient ?? profile.answer?.patient;
  const staffId = chosen || preferred || doctors[0]?.staffId || '';
  const doctor = doctors.find((one) => one.staffId === staffId);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!picked || !doctor) return;
    const name = patient?.fullName ?? '';
    const arrival = { patientId: picked.id, name, staffId, doctor: doctor.fullName };
    if (await checkIn.give(arrival)) setPicked(undefined);
  }

  return (
    <section
      aria-label={words.giveTitle}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="text-heading">{words.giveTitle}</h2>
      {checkIn.said && (
        <p
          role={checkIn.said.tone === 'refused' ? 'alert' : 'status'}
          className={`ck-user-text font-medium ${
            checkIn.said.tone === 'refused'
              ? 'text-danger'
              : checkIn.said.tone === 'kept'
                ? 'text-warning'
                : ''
          }`}
        >
          {checkIn.said.text}
        </p>
      )}
      {doctors.length === 0 ? (
        <p className="text-muted">{words.noDoctors}</p>
      ) : picked ? (
        <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
          <p className="ck-user-text font-medium">{patient?.fullName}</p>
          <SelectField
            label={words.doctor}
            value={staffId}
            onChange={(event) => setChosen(event.target.value)}
            options={doctors.map((one) => ({ value: one.staffId, label: one.fullName }))}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" pending={checkIn.pending}>
              {words.give}
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                checkIn.clear();
                setPicked(undefined);
              }}
            >
              {words.anotherPatient}
            </Button>
          </div>
        </form>
      ) : (
        <FindPatient
          roles={roles}
          onPicked={(id, found) => {
            checkIn.clear();
            setPicked({ id, ...(found && { patient: found }) });
          }}
        />
      )}
    </section>
  );
}
