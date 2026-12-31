import type { PatientSearchResult } from '@clinickel/contracts';
import { PATIENT_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, Dialog, TextField, type DataState } from '@clinickel/ui';
import { useState, type FormEvent, type RefObject } from 'react';
import { allows } from './allows.ts';
import { PatientForm } from './PatientForm.tsx';
import { PatientList } from './PatientList.tsx';
import { useAnswer } from './useAnswer.ts';

/** Typed digits start a new patient's number, anything else their name. */
const startFrom = (search: string) =>
  /^[\d\s+-]*$/.test(search) ? { phone: search } : { fullName: search };

export function PatientSearch({
  roles,
  remembered,
}: {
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
      {search.length >= 2 && (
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
