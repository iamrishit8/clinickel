/**
 * The medicines in a dictation, on request: what was picked out, beside the words it came from.
 * The doctor chooses each medicine and ticks every part before any of it is on the prescription.
 */
import {
  MAX_SPOKEN_TEXT,
  type DraftField,
  type SpokenMedicines as Found,
  type UsedPage,
} from '@clinickel/contracts';
import { newId, reviewKeys, todayInIndia } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Checkbox, useToast } from '@clinickel/ui';
import { useRef, useState } from 'react';
import { ApiError, post } from '../auth/api.ts';
import { useOutbox } from '../device/outbox.ts';
import { Medicine } from './paper/Review.tsx';
import { asReview, openProblems, startReview, type ReviewState } from './paper/reviewState.ts';

/** The reader thinks before it answers. */
const WAIT_MS = 60_000;

type Why = 'unreachable' | 'failed';
const whyOf = (thrown: unknown): Why =>
  thrown instanceof ApiError && (thrown.code === 'unreachable' || thrown.code === 'unavailable')
    ? 'unreachable'
    : 'failed';

export function SpokenMedicines({
  patientId,
  text,
  onAdded,
  onClose,
}: {
  patientId: string;
  /** The words as they stand now. */
  text: string;
  onAdded: () => void;
  /** Offered once the words are in the note and only this is left. */
  onClose: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const words = t.clinical.dictation.medicines;
  const paper = t.clinical.paper;
  const toast = useToast();
  const { scripts } = useOutbox();
  const [found, setFound] = useState<{ of: string; answer: Found }>();
  const [review, setReview] = useState<ReviewState>();
  const [finding, setFinding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notFound, setNotFound] = useState<Why>();
  const [notAdded, setNotAdded] = useState<Why>();
  // One key for one request, so that sending it again after a lost answer adds nothing twice.
  const sending = useRef<{ body: string; key: string }>(undefined);

  async function find() {
    setFinding(true);
    setNotFound(undefined);
    setNotAdded(undefined);
    try {
      const answer = await post<Found>(
        '/api/dictation/medicines',
        { patientId, text },
        undefined,
        undefined,
        WAIT_MS,
      );
      setFound({ of: text, answer });
      setReview(startReview(answer.draft, answer.matches, (line) => line, {}));
    } catch (thrown) {
      setNotFound(whyOf(thrown));
    } finally {
      setFinding(false);
    }
  }

  // Changes to today's prescription still on this device would clash with what is added here.
  const unsent = scripts.some(
    (draft) => draft.patientId === patientId && draft.date === todayInIndia(new Date()),
  );

  async function add(state: ReviewState, { draft }: Found) {
    if (openProblems(draft, state).size > 0) return setReview({ ...state, tried: true });
    const request = { patientId, draft, review: asReview(state) };
    const body = JSON.stringify(request);
    if (sending.current?.body !== body) sending.current = { body, key: newId() };
    setSaving(true);
    setNotAdded(undefined);
    try {
      const { result } = await post<{ result: UsedPage }>(
        '/api/dictation/add-medicines',
        request,
        sending.current.key,
      );
      toast.show({
        tone: 'success',
        title:
          result.alreadyThere.length > 0
            ? paper.check.alreadyThere(result.alreadyThere.join(', '))
            : words.added,
      });
      setFound(undefined);
      setReview(undefined);
      onAdded();
    } catch (thrown) {
      setNotAdded(whyOf(thrown));
    } finally {
      setSaving(false);
    }
  }

  const tooLong = text.trim().length > MAX_SPOKEN_TEXT;
  const answer = found?.answer;
  const draft = answer?.draft;
  const problems = draft && review ? openProblems(draft, review) : new Map<string, never>();
  const required = new Set(draft && review ? reviewKeys(draft, asReview(review)) : []);
  const kept = review?.medicines.some((item) => item.keep);

  function tick(key: string, label: string) {
    if (!review || !required.has(key)) return null;
    const others = review.confirmed.filter((one) => one !== key);
    return (
      <Checkbox
        label={words.checked}
        aria-label={words.checkedNamed(label)}
        checked={review.confirmed.includes(key)}
        onChange={(event) =>
          setReview({ ...review, confirmed: event.target.checked ? [...others, key] : others })
        }
      />
    );
  }

  return (
    <div role="group" aria-label={words.title} className="flex w-full flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <Button pending={finding} disabled={tooLong} onClick={() => void find()}>
          {found ? words.again : words.find}
        </Button>
        {onClose && (
          <Button variant="quiet" onClick={onClose}>
            {words.close}
          </Button>
        )}
      </div>
      {!found && <p className="text-muted">{words.privacy}</p>}
      {tooLong && <p className="text-warning">{words.tooLong}</p>}
      {notFound && (
        <p role="alert" className="text-danger">
          {words.notFound[notFound]}
        </p>
      )}
      {answer && draft && review && (
        <>
          {answer.demonstration && <p className="text-warning">{words.demonstration}</p>}
          {found.of !== text && <p className="text-warning">{words.changed}</p>}
          {draft.medicines.length === 0 ? (
            <p>{words.none}</p>
          ) : (
            <p className="text-warning">{words.draftWarning}</p>
          )}
          {draft.missed && (
            <div>
              <p className="text-warning">{words.missed}</p>
              {tick('missed', words.missed)}
            </div>
          )}
          {!answer.databaseSearched && <p className="text-warning">{paper.match.ownListOnly}</p>}
          <ol aria-label={words.title} className="flex w-full flex-col gap-4">
            {draft.medicines.map((read, index) => {
              const item = review.medicines[index];
              if (!item) return null;
              const number = String(index + 1);
              return (
                <li key={item.id} className="border-l-2 border-border pl-2">
                  <Medicine
                    spoken
                    writtenAs={words.said}
                    number={index + 1}
                    read={read}
                    matching={answer.matches[index]}
                    item={item}
                    onItem={(next, part) =>
                      setReview({
                        ...review,
                        medicines: review.medicines.map((one, at) => (at === index ? next : one)),
                        // A tick is for what was on screen when it was given.
                        confirmed: part
                          ? review.confirmed.filter(
                              (one) => one !== `medicines.${String(index)}.${part}`,
                            )
                          : review.confirmed,
                      })
                    }
                    row={(part, children) => {
                      const key = `medicines.${String(index)}.${part}`;
                      const name = part === 'medicine' ? 'name' : part;
                      const field: DraftField | null = read[name];
                      const heard = answer.heard[index]?.[name];
                      const problem = problems.get(key);
                      return (
                        <div key={key} data-field={key} className="flex flex-col">
                          {children}
                          <p className="flex flex-wrap gap-x-2">
                            <span
                              className={
                                field && field.confidence !== 'high' ? 'text-warning' : 'text-muted'
                              }
                            >
                              {field ? words.confidence[field.confidence] : words.notSaid}
                            </span>
                            {heard && (
                              <span className="ck-user-text text-muted">{words.heard(heard)}</span>
                            )}
                            {review.tried && problem && (
                              <span className="text-danger">
                                {problem === 'unticked'
                                  ? words.unticked
                                  : paper.check.problems[problem]}
                              </span>
                            )}
                          </p>
                          {tick(key, `${paper.medicine[name]} ${number}`)}
                        </div>
                      );
                    }}
                  />
                </li>
              );
            })}
          </ol>
          {draft.medicines.length > 0 && (
            <>
              <p>{words.complete(draft.medicines.length)}</p>
              {tick('complete', words.completeLabel)}
              {review.tried && problems.has('complete') && (
                <p className="text-danger">{words.unticked}</p>
              )}
              <p role="status" className={problems.size > 0 ? 'text-warning' : 'text-muted'}>
                {paper.check.left(problems.size)}
              </p>
              {unsent && <p className="text-warning">{words.unsent}</p>}
              {notAdded && (
                <p role="alert" className="text-danger">
                  {words.notAdded[notAdded]}
                </p>
              )}
              <Button
                variant="primary"
                pending={saving}
                disabled={!kept || unsent}
                onClick={() => void add(review, answer)}
              >
                {words.add}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}
