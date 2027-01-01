/**
 * Today's prescription: pick a medicine, say how it is taken, Enter, and on to the next. Saved as
 * it is written, and kept on the device while the hub is away.
 */
import {
  MAX_ADVICE,
  MAX_LINES,
  type MedicineMatch,
  type PatientSummary,
  type Prescription,
  type PrescriptionLine,
  type Prescriptions,
} from '@clinickel/contracts';
import { emptyPrescription, newId } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextArea, ToneBadge } from '@clinickel/ui';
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

export function PrescriptionWriter({ patient }: { patient: PatientSummary }) {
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
  });
  const { open, answer, problem, refresh, draft, progress, cannotKeep } = script;
  const [editing, setEditing] = useState<PrescriptionLine>();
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

  const pick = ({ brand, salts, form }: MedicineMatch) =>
    setEditing(blankLine({ brand, salts, form }));

  const status = progress === 'saving' ? words.saving : progress === 'saved' ? words.saved : '';
  const items = open?.value.items ?? [];

  return (
    <section aria-label={words.title} className="flex flex-col gap-2">
      <h2 className="text-heading">{words.title}</h2>
      <p className="text-muted">{words.unsigned}</p>
      <p>
        <ToneBadge tone="warning" label={words.notChecked} />
      </p>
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
              saveLabel={items.some((one) => one.id === editing.id) ? words.update : words.add}
              onSave={save}
              onCancel={done}
            />
          ) : items.length < MAX_LINES ? (
            <div ref={search}>
              <MedicineSearch
                onPick={pick}
                onTyped={(name) => setEditing(blankLine({ brand: name, salts: [], form: null }))}
              />
            </div>
          ) : (
            <p className="text-warning">{words.full(MAX_LINES)}</p>
          )}
          <TextArea
            label={words.advice}
            hint={words.adviceHint}
            rows={2}
            maxLength={MAX_ADVICE}
            value={open.value.advice}
            onChange={(event) => script.change({ ...open.value, advice: event.target.value })}
            onBlur={script.flush}
          />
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
      {answer
        ? answer.earlier.length > 0 && (
            <details>
              <summary className="min-h-control cursor-pointer content-center underline">
                {words.earlier}
              </summary>
              <ul aria-label={words.earlier} className="flex flex-col gap-3">
                {answer.earlier.map((one, index) => (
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
