/**
 * Today's prescription: pick a medicine, say how it is taken, Enter, and on to the next. Saved as
 * it is written, and kept on the device while the hub is away.
 */
import {
  MAX_ADVICE,
  MAX_LINES,
  type PatientSummary,
  type Prescription,
  type PrescriptionLine,
  type Prescriptions,
} from '@clinickel/contracts';
import {
  addToPrescription,
  ageOn,
  emptyPrescription,
  medicineKey,
  newId,
  samePrescription,
  todayInIndia,
  USUAL_DOSE_AGE,
  type Added,
} from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextArea } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { useOutbox } from '../device/outbox.ts';
import { prescriptions } from '../device/prescriptions.ts';
import { device, type PrescriptionDraft } from '../device/store.ts';
import { MedicineSearch } from '../medicines/MedicineSearch.tsx';
import { useAnswer } from '../patients/useAnswer.ts';
import { useDraft } from '../patients/useDraft.ts';
import { medicineName } from './describe.ts';
import { LineForm } from './LineForm.tsx';
import { PrescriptionLines } from './PrescriptionLines.tsx';
import { QuickAdd } from './QuickAdd.tsx';
import { SafetyPanel, useSafetyCheck } from './SafetyPanel.tsx';
import { SignedPrescriptions } from './SignedPrescriptions.tsx';
import { Signing } from './Signing.tsx';
import { Templates } from './Templates.tsx';
import { useHabits } from './useHabits.ts';

const blankLine = (
  medicine: Pick<PrescriptionLine, 'brand' | 'salts' | 'form'>,
): PrescriptionLine => ({
  id: newId(),
  ...medicine,
  dose: '',
  frequency: '',
  food: null,
  duration: null,
  instructions: '',
});

/** What one tap put on, and a way back while nothing else has changed since. */
function JustAdded({
  added,
  before,
  onUndo,
}: {
  added: Added;
  before: Prescription;
  onUndo: () => void;
}) {
  const words = useI18n().t.prescriptions;
  const changed = !samePrescription(before, added.prescription);
  return (
    <div className="flex flex-col items-start gap-1">
      <p role="status">
        {[
          words.added(added.added),
          added.alreadyThere > 0 && words.alreadyThere(added.alreadyThere),
          added.noRoom > 0 && words.noRoom(added.noRoom),
          added.adviceNoRoom && words.adviceNoRoom,
          added.added > 0 && words.checkDoses,
        ]
          .filter(Boolean)
          .join(' ')}
      </p>
      {changed && <Button onClick={onUndo}>{words.undo}</Button>}
    </div>
  );
}

/** The saved prescription and the one written here, for the doctor to choose between. */
function Clash({
  draft,
  onChosen,
}: {
  draft: PrescriptionDraft;
  onChosen: (value: Prescription) => void;
}) {
  const words = useI18n().t.prescriptions;
  const { answer, problem, refresh } = useAnswer<Prescriptions>('/api/prescriptions/read', {
    patientId: draft.patientId,
  });
  const saved = answer?.today === draft.date ? answer.mine : undefined;
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-lg border-2 border-danger p-3">
      <p className="text-danger">{words.clash}</p>
      {problem && <Button onClick={refresh}>{words.loadAgain}</Button>}
      {saved && (
        <>
          <p className="font-medium">{words.savedVersion}</p>
          {saved.items.length === 0 && !saved.advice && <p>{words.nothing}</p>}
          <PrescriptionLines prescription={saved} />
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => void prescriptions.keepMine(device, draft.id, saved).then(onChosen)}
            >
              {words.keepMine}
            </Button>
            <Button
              onClick={() =>
                void prescriptions.discard(device, draft.id).then(() => onChosen(saved))
              }
            >
              {words.useSaved}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function PrescriptionWriter({
  patient,
  records,
  revision,
  onSigned,
}: {
  patient: PatientSummary;
  /** How many other records were merged into this one. */
  records: number;
  /** Rises when the patient's record changes, so that it is checked against again. */
  revision: number;
  onSigned: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.prescriptions;
  const { scripts, sendScript } = useOutbox();
  const script = useDraft<Prescription, Prescriptions>({
    patient,
    path: '/api/prescriptions/read',
    kind: prescriptions,
    waiting: scripts,
    send: sendScript,
    empty: emptyPrescription,
    records,
  });
  const { open, answer, problem, refresh, draft, progress, cannotKeep } = script;
  const { habits, problem: habitsProblem, refresh: readHabits } = useHabits();
  const adult =
    patient.dateOfBirth !== null &&
    ageOn(patient.dateOfBirth, todayInIndia(new Date())) >= USUAL_DOSE_AGE;
  const [editing, setEditing] = useState<PrescriptionLine>();
  // The new line that was filled from habit, if the one being edited is it.
  const [filled, setFilled] = useState<string>();
  const [last, setLast] = useState<{ added: Added; before: Prescription }>();
  // Back to the search box for the next medicine, once a line is done with.
  const [again, setAgain] = useState(false);
  const search = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!again || editing) return;
    search.current?.querySelector<HTMLInputElement>('[role="combobox"]')?.focus();
    setAgain(false);
  }, [again, editing]);

  const done = () => {
    setEditing(undefined);
    setAgain(true);
  };

  function save(line: PrescriptionLine) {
    if (!open) return;
    const { items } = open.value;
    script.change({
      ...open.value,
      items: items.some((one) => one.id === line.id)
        ? items.map((one) => (one.id === line.id ? line : one))
        : [...items, line],
    });
    done();
  }

  function pick({ brand, salts, form }: Pick<PrescriptionLine, 'brand' | 'salts' | 'form'>) {
    const line = blankLine({ brand, salts, form });
    const key = medicineKey(line);
    const usual = adult
      ? habits?.medicines.find((one) => medicineKey(one) === key)?.usual
      : undefined;
    setFilled(usual ? line.id : undefined);
    setEditing({ ...line, ...usual });
  }

  function add(source: Prescription) {
    if (!open) return;
    const added = addToPrescription(open.value, source, newId);
    setLast({ added, before: open.value });
    if (!samePrescription(added.prescription, open.value)) script.change(added.prescription);
  }

  const status = progress === 'saving' ? words.saving : progress === 'saved' ? words.saved : '';
  const items = open?.value.items ?? [];
  const safety = useSafetyCheck(patient.id, items, revision);
  const signedToday = answer?.signed.find(
    (one) => one.mine && one.current && one.date === open?.date,
  );
  const unsigned = answer?.earlier.filter((one) => !one.signed) ?? [];

  return (
    <section aria-label={words.title} className="flex flex-col gap-2">
      <h2 className="text-heading">{words.title}</h2>
      <p className="text-muted">{words.unsigned}</p>
      {!open && <p className="text-warning">{words.safety.unopened}</p>}
      {open && (
        <>
          {!open.loaded && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-warning">{words.notLoaded}</p>
              <Button onClick={refresh}>{words.loadAgain}</Button>
            </div>
          )}
          <PrescriptionLines
            label={words.lines}
            prescription={{ items, advice: '' }}
            actions={(line) => (
              <span className="flex flex-wrap gap-2">
                <Button
                  variant="quiet"
                  aria-label={words.editLine(medicineName(line))}
                  onClick={() => setEditing(line)}
                >
                  {words.edit}
                </Button>
                <Button
                  variant="quiet"
                  aria-label={words.removeLine(medicineName(line))}
                  onClick={() => {
                    script.change({
                      ...open.value,
                      items: items.filter((one) => one.id !== line.id),
                      overrides: open.value.overrides?.filter(
                        (one) => !one.lines.includes(line.id),
                      ),
                    });
                    if (editing?.id === line.id) setEditing(undefined);
                    setAgain(true);
                  }}
                >
                  {words.remove}
                </Button>
              </span>
            )}
          />
          {editing ? (
            <LineForm
              key={editing.id}
              line={editing}
              filled={filled === editing.id}
              saveLabel={items.some((one) => one.id === editing.id) ? words.update : words.add}
              onSave={save}
              onCancel={done}
            />
          ) : (
            <>
              {items.length < MAX_LINES ? (
                <div ref={search}>
                  <MedicineSearch
                    onPick={pick}
                    onTyped={(name) => pick({ brand: name, salts: [], form: null })}
                  />
                </div>
              ) : (
                <p className="text-warning">{words.full(MAX_LINES)}</p>
              )}
              {last && samePrescription(open.value, last.added.prescription) && (
                <JustAdded
                  {...last}
                  onUndo={() => {
                    script.change(last.before);
                    setLast(undefined);
                  }}
                />
              )}
              <QuickAdd
                habits={habits}
                problem={habitsProblem}
                onRetry={readHabits}
                earlier={answer?.earlier}
                adult={adult}
                room={items.length < MAX_LINES}
                onAdd={add}
                onPick={pick}
              />
            </>
          )}
          <SafetyPanel
            items={items}
            check={safety}
            overrides={open.value.overrides ?? []}
            onOverrides={(overrides) => script.change({ ...open.value, overrides })}
          />
          <TextArea
            label={words.advice}
            hint={words.adviceHint}
            rows={2}
            maxLength={MAX_ADVICE}
            value={open.value.advice}
            onChange={(event) => script.change({ ...open.value, advice: event.target.value })}
            onBlur={script.flush}
          />
          <Templates current={open.value} habits={habits} onChanged={readHabits} />
        </>
      )}
      {cannotKeep && (
        <p role="alert" className="text-danger">
          {words.cannotKeep}
        </p>
      )}
      <p role="status" className={draft?.unreached ? 'text-warning' : 'text-muted'}>
        {draft?.status === 'refused' ? '' : draft?.unreached ? words.kept : status}
      </p>
      {draft?.status === 'refused' &&
        (draft.code === 'conflict' ? (
          <Clash draft={draft} onChosen={script.choose} />
        ) : (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-danger">{words.refused}</p>
            <Button
              onClick={() =>
                void prescriptions.retry(device, draft.id).then(() => sendScript(draft.id))
              }
            >
              {words.retry}
            </Button>
          </div>
        ))}
      {open && (
        <Signing
          patient={patient}
          date={open.date}
          value={open.value}
          safety={safety}
          signed={signedToday}
          // Nothing is signed that the hub does not have exactly as it is on screen.
          ready={open.loaded && !draft && progress !== 'saving' && !editing && answer !== undefined}
          onSigned={() => {
            refresh();
            onSigned();
          }}
          onChanged={() => {
            script.reload();
            safety.refresh();
          }}
        />
      )}
      {answer && <SignedPrescriptions signed={answer.signed} />}
      {answer
        ? unsigned.length > 0 && (
            <details>
              <summary className="min-h-control cursor-pointer content-center underline">
                {words.earlier}
              </summary>
              <ul aria-label={words.earlier} className="flex flex-col gap-3">
                {unsigned.map((one, index) => (
                  <li key={`${one.date} ${String(index)}`} className="flex flex-col gap-2">
                    <p className="ck-user-text font-medium">
                      {[formatDate(locale, one.date), one.doctor].filter(Boolean).join(', ')}
                    </p>
                    <PrescriptionLines prescription={one.prescription} />
                  </li>
                ))}
              </ul>
            </details>
          )
        : problem && <p className="text-warning">{words.unchecked}</p>}
    </section>
  );
}
