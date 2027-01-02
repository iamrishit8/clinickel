/**
 * Today's handwriting, beside the visit note and kept as drawn. Every stroke goes to the device
 * first and then to the hub (`device/ink.ts`), so there is no save button and nothing to lose.
 */
import type { InkStroke, PatientSummary, VisitInk as Answer } from '@clinickel/contracts';
import { inkRoom, newId } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { ink } from '../../device/ink.ts';
import { useOutbox } from '../../device/outbox.ts';
import { device } from '../../device/store.ts';
import { useDraft } from '../useDraft.ts';
import { InkPad, type InkTool } from './InkPad.tsx';
import { InkSheet } from './InkSheet.tsx';

const noInk = (): InkStroke[] => [];

/** One thing done on this screen, so that it can be undone. */
type Step = { drew: ReadonlySet<string> } | { rubbed: InkStroke[] };

export function VisitInk({
  patient,
  records,
}: {
  patient: PatientSummary;
  /** How many other records were merged into this one. */
  records: number;
}) {
  const { locale, t } = useI18n();
  const words = t.clinical.ink;
  const { ink: waiting, sendInk } = useOutbox();
  const sheet = useDraft<InkStroke[], Answer>({
    patient,
    path: '/api/clinical/ink',
    kind: ink,
    waiting,
    send: sendInk,
    empty: noInk,
    records,
  });
  const { open, answer, problem, refresh, draft, progress, cannotKeep } = sheet;
  // Opened only when asked for: a finger meant to scroll the page must not mark the sheet.
  const [writing, setWriting] = useState(false);
  const [tool, setTool] = useState<InkTool>('pen');
  const [steps, setSteps] = useState<Step[]>([]);
  const strokes = open?.value ?? [];
  const room = inkRoom(strokes);

  function draw(drawn: InkStroke[]) {
    setSteps([...steps, { drew: new Set(drawn.map((stroke) => stroke.id)) }]);
    sheet.change([...strokes, ...drawn]);
  }

  function erase(ids: ReadonlySet<string>) {
    setSteps([...steps, { rubbed: strokes.filter((stroke) => ids.has(stroke.id)) }]);
    sheet.change(strokes.filter((stroke) => !ids.has(stroke.id)));
  }

  function undo() {
    const step = steps.at(-1);
    if (!step) return;
    setSteps(steps.slice(0, -1));
    sheet.change(
      'drew' in step
        ? strokes.filter((stroke) => !step.drew.has(stroke.id))
        : // Drawn afresh: what was rubbed out stays rubbed out in the record.
          [...strokes, ...step.rubbed.map(({ points }) => ({ id: newId(), points }))],
    );
  }

  const status = progress === 'saving' ? words.saving : progress === 'saved' ? words.saved : '';

  return (
    <section aria-label={words.title} className="flex flex-col gap-2">
      <h2 className="text-heading">{words.title}</h2>
      <p className="text-muted">{words.help}</p>
      {open && !open.loaded && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-warning">{words.notLoaded}</p>
          <Button onClick={refresh}>{t.clinical.noteLoadAgain}</Button>
        </div>
      )}
      {open && !writing && (
        <>
          <Button className="self-start" onClick={() => setWriting(true)}>
            {words.write}
          </Button>
          {strokes.length > 0 && (
            <InkSheet aria-label={words.shown(strokes.length)} strokes={strokes} />
          )}
        </>
      )}
      {open && writing && (
        <>
          <div className="flex flex-wrap gap-2">
            {(['pen', 'eraser'] as const).map((one) => (
              <Button
                key={one}
                variant={tool === one ? 'primary' : 'secondary'}
                aria-pressed={tool === one}
                onClick={() => setTool(one)}
              >
                {words[one]}
              </Button>
            ))}
            <Button disabled={steps.length === 0} onClick={undo}>
              {words.undo}
            </Button>
            <Button onClick={() => setWriting(false)}>{words.done}</Button>
          </div>
          <InkPad
            label={words.pad(strokes.length)}
            strokes={strokes}
            tool={tool}
            room={room}
            onDraw={draw}
            onErase={erase}
          />
          {room === 0 && <p className="text-warning">{words.full}</p>}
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
      {draft?.status === 'refused' && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-danger">{words.refused}</p>
          <Button onClick={() => void ink.retry(device, draft.id).then(() => sendInk(draft.id))}>
            {t.clinical.noteRetry}
          </Button>
        </div>
      )}
      {answer
        ? answer.earlier.length > 0 && (
            <details>
              <summary className="min-h-control cursor-pointer content-center underline">
                {words.earlier}
              </summary>
              <ul aria-label={words.earlier} className="flex flex-col gap-2">
                {answer.earlier.map((one, index) => {
                  const by = [formatDate(locale, one.date), one.doctor].filter(Boolean).join(', ');
                  return (
                    <li key={`${one.date} ${String(index)}`} className="flex flex-col gap-1">
                      <p className="ck-user-text font-medium">{by}</p>
                      <InkSheet aria-label={words.sheetOf(by)} strokes={one.strokes} />
                    </li>
                  );
                })}
              </ul>
            </details>
          )
        : problem && <p className="text-warning">{words.unchecked}</p>}
    </section>
  );
}
