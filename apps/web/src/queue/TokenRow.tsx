/** One token and the steps that can follow. */
import type { PublicSite, QueueEntry } from '@clinickel/contracts';
import { isAwaiting, isOpen, QUEUE_MOVES, type QueueStatus } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import type { Messages } from '@clinickel/i18n';
import { Button } from '@clinickel/ui';
import { summaryLine } from '../patients/describe.ts';
import { useSave } from '../setup/useSave.ts';
import { patientHref } from '../shell/routes.ts';
import { PriorityDialog } from './PriorityDialog.tsx';
import { TokenCode } from './TokenCode.tsx';

function moveLabel(words: Messages['tokens']['moves'], from: QueueStatus, to: QueueStatus) {
  switch (to) {
    case 'vitals':
      return words.toVitals;
    case 'ready':
      return from === 'consulting' ? words.sendBack : words.vitalsDone;
    case 'consulting':
      return from === 'done' ? words.reopen : words.toDoctor;
    case 'done':
      return words.done;
    case 'waiting':
      return from === 'left' ? words.cameBack : words.backToWaiting;
    case 'left':
      return words.left;
  }
}

/** What is said about a patient's priority, and why. */
function priorityLine(words: Messages['tokens']['priority'], entry: QueueEntry) {
  const { priority, priorityReason } = entry;
  if (priority === 'none') return priorityReason && words.removed(priorityReason);
  return priorityReason
    ? `${words.levels[priority]}: ${priorityReason}`
    : priority === 'elderly' && words.byAge;
}

export function TokenRow({
  entry,
  canMove,
  canPrioritise,
  busy,
  current,
  changed,
  site,
  print,
}: {
  /** Where the public pages are, once known. */
  site: PublicSite | undefined;
  entry: QueueEntry;
  canMove: boolean;
  canPrioritise: boolean;
  /** Someone else is with this doctor. */
  busy: boolean;
  /** The queue has just been read. A wait worked out earlier is no longer true. */
  current: boolean;
  changed: () => void;
  /** Absent where tokens are not given from here. */
  print: (() => void) | undefined;
}) {
  const { locale, t } = useI18n();
  const words = t.tokens;
  const { pending, error, save } = useSave(changed, { quiet: true });
  const { patient, number, status } = entry;
  const why = priorityLine(words.priority, entry);

  async function move(to: QueueStatus) {
    const body = { entryId: entry.id, from: status, to };
    // A refusal may mean the queue has moved on; ask again.
    if (!(await save('/api/queue/move', body))) changed();
  }

  return (
    <li
      aria-label={`${words.token(number)} ${patient.fullName}`}
      className={`flex flex-wrap items-center gap-3 rounded-lg border bg-surface px-3 py-2 ${
        status === 'consulting' ? 'border-accent' : 'border-border'
      }`}
    >
      <span className="min-w-10 text-center font-mono text-heading" aria-hidden="true">
        {number}
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium">
          <a className="ck-user-text underline" href={patientHref(patient.id)}>
            {patient.fullName}
          </a>
        </p>
        <p className="text-muted">{summaryLine(locale, t, patient)}</p>
        {why && (
          <p
            className={`ck-user-text ${
              entry.priority === 'emergency'
                ? 'font-medium text-danger'
                : entry.priority === 'elderly'
                  ? 'font-medium text-warning'
                  : 'text-muted'
            }`}
          >
            {why}
          </p>
        )}
        <p className="font-medium">
          {[
            entry.turn === 1 && words.priority.next,
            words.statuses[status],
            entry.appointmentTime && words.booked(entry.appointmentTime),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {current && entry.wait?.state === 'expected' && (
          <p>{words.wait.range(entry.wait.from, entry.wait.to)}</p>
        )}
        {entry.repeated && <p className="text-warning">{words.repeated}</p>}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
      </div>
      {(canMove || canPrioritise) && (
        <div className="flex flex-wrap gap-2">
          {print && isOpen(status) && (
            <Button variant="quiet" aria-label={words.printNamed(patient.fullName)} onClick={print}>
              {words.print}
            </Button>
          )}
          {site && isOpen(status) && <TokenCode entry={entry} site={site} />}
          {canPrioritise && isAwaiting(status) && (
            <PriorityDialog entry={entry} changed={changed} />
          )}
          {(canMove ? QUEUE_MOVES[status] : []).map((to, index) => (
            <Button
              key={to}
              variant={index === 0 && status !== 'done' ? 'secondary' : 'quiet'}
              pending={pending}
              disabled={busy && to === 'consulting'}
              onClick={() => void move(to)}
            >
              {moveLabel(words.moves, status, to)}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}
