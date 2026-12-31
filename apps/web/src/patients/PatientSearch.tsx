import type { PatientSearchResult, PatientSummary } from '@clinickel/contracts';
import { PATIENT_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, Dialog, TextField, type DataState } from '@clinickel/ui';
import { useEffect, useState, type FormEvent, type RefObject } from 'react';
import { useOutbox } from '../device/outbox.ts';
import { searchKept } from '../device/search.ts';
import { device } from '../device/store.ts';
import { allows } from './allows.ts';
import { PatientForm } from './PatientForm.tsx';
import { PatientList } from './PatientList.tsx';
import { useAnswer } from './useAnswer.ts';

/** Patients from the device's own copies, for while the hub cannot be reached. */
function KeptResults({ search, onRetry }: { search: string; onRetry?: () => void }) {
  const { t } = useI18n();
  const { owner } = useOutbox();
  const [found, setFound] = useState<PatientSummary[]>();
  useEffect(() => {
    void device
      .recent(owner)
      .then(async (records) => {
        const all = records.map((record) => record.summary);
        const shown = (search ? searchKept(all, search) : all).slice(0, 20);
        setFound(shown);
        await device.sawOffline(
          owner,
          shown.map((patient) => patient.id),
        );
      })
      .catch(() => setFound([]));
  }, [owner, search]);
  if (!found) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-heading">{t.device.recent}</h2>
      <p className="text-warning">{t.device.onlyHere}</p>
      {found.length > 0 ? (
        <PatientList label={t.device.recent} patients={found} />
      ) : (
        <p className="text-muted">{t.device.noneHere}</p>
      )}
      {onRetry && (
        <Button className="self-start" onClick={onRetry}>
          {t.device.retry}
        </Button>
      )}
    </section>
  );
}

/** Typed digits start a new patient's number, anything else their name. */
const startFrom = (search: string) =>
  /^[\d\s+-]*$/.test(search) ? { phone: search } : { fullName: search };

export function PatientSearch({
  roles,
  remembered,
  offline,
}: {
  /** The last connection check did not reach the hub. */
  offline: boolean;
  roles: readonly StaffRole[];
  /** What was last looked for, so that coming back from a patient's page shows it again. */
  remembered: RefObject<string>;
}) {
  const { t } = useI18n();
  const words = t.patients;
  const [text, setText] = useState(remembered.current);
  const [search, setSearch] = useState(remembered.current);
  const [registering, setRegistering] = useState(false);
  const { answer, problem, refresh } = useAnswer<PatientSearchResult>(
    '/api/patients/search',
    search.length >= 2 ? { search } : undefined,
  );

  const { owner } = useOutbox();
  useEffect(() => {
    if (answer && !problem) void device.remember(owner, answer.patients).catch(() => undefined);
    if (problem === 'refused') void device.forgetRecords().catch(() => undefined);
  }, [owner, answer, problem]);
  const away = problem === 'unreachable' && !answer;

  function submit(event: FormEvent) {
    event.preventDefault();
    remembered.current = text.trim();
    if (remembered.current === search) refresh();
    else setSearch(remembered.current);
  }

  const why =
    problem === 'unreachable'
      ? t.access.unreachable
      : problem === 'refused'
        ? words.refused
        : undefined;
  const state: DataState<PatientSearchResult> = answer
    ? { status: 'ready', data: answer, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? { status: 'error', title: words.loadFailed, ...(why && { description: why }) }
      : { status: 'loading' };

  return (
    <div className="flex flex-col gap-4">
      <form role="search" className="flex flex-col gap-2" onSubmit={submit}>
        <TextField
          label={words.searchLabel}
          hint={words.searchHelp}
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary">
            {words.search}
          </Button>
          {allows(roles, PATIENT_PERMISSIONS.register) && (
            <Dialog
              title={words.register}
              open={registering}
              onOpenChange={setRegistering}
              trigger={<Button>{words.register}</Button>}
            >
              <PatientForm start={startFrom(search)} onDone={() => setRegistering(false)} />
            </Dialog>
          )}
        </div>
      </form>
      {search.length < 2 && offline && <KeptResults search="" />}
      {search.length >= 2 && away && <KeptResults search={search} onRetry={refresh} />}
      {search.length >= 2 && !away && (
        <DataView
          state={state}
          isEmpty={(found) => found.patients.length === 0}
          empty={{ title: words.none, description: words.noneHelp }}
          onRetry={refresh}
        >
          {(found) => (
            <>
              <PatientList label={words.results} patients={found.patients} />
              {found.more && <p className="text-muted">{words.more}</p>}
            </>
          )}
        </DataView>
      )}
    </div>
  );
}
