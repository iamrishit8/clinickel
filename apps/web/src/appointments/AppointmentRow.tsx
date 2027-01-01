/**
 * One booking and what can be done with it. Nothing here is queued on the device: a change made
 * with the hub out of reach is not made, and says so.
 */
import type { Appointment } from '@clinickel/contracts';
import { CANCEL_REASONS, hasPassed, momentInIndia, type CancelReason } from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, SelectField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { showPhone } from '../patients/describe.ts';
import { SaveBar } from '../setup/SaveBar.tsx';
import { useSave } from '../setup/useSave.ts';
import { patientHref } from '../shell/routes.ts';
import { doctorName, type Book } from './book.ts';
import { SlotPicker, type Choice } from './SlotPicker.tsx';

const seenOf = ({ id, date, time }: Appointment) => ({ appointmentId: id, seen: { date, time } });

function MoveForm({
  book,
  appointment,
  onDone,
}: {
  book: Book;
  appointment: Appointment;
  onDone: () => void;
}) {
  const words = useI18n().t.appointments;
  const { branchId, staffId, date } = appointment;
  const today = momentInIndia(new Date()).date;
  // A booking at a branch since closed has to go to an open one.
  const open = book.branches.some((one) => one.id === branchId);
  const [choice, setChoice] = useState<Choice>({
    branchId: open ? branchId : (book.branches[0]?.id ?? ''),
    staffId,
    date: date < today ? today : date,
    time: '',
  });
  const { pending, error, save, clear } = useSave(() => {
    book.changed();
    onDone();
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!choice.time) return;
    // A refusal may mean the book has moved on; ask again.
    if (!(await save('/api/appointments/move', { ...seenOf(appointment), ...choice }))) {
      book.changed();
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
      <SlotPicker
        book={book}
        moving={appointment.id}
        choice={choice}
        onChange={(next) => {
          clear();
          setChoice(next);
        }}
      />
      {!choice.time && <p className="text-muted">{words.chooseTime}</p>}
      <SaveBar pending={pending || !choice.time} error={error} label={words.move} />
    </form>
  );
}

function CancelForm({
  book,
  appointment,
  onDone,
}: {
  book: Book;
  appointment: Appointment;
  onDone: () => void;
}) {
  const words = useI18n().t.appointments;
  const [reason, setReason] = useState<CancelReason>('patient');
  const { pending, error, save } = useSave(() => {
    book.changed();
    onDone();
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!(await save('/api/appointments/cancel', { ...seenOf(appointment), reason }))) {
      book.changed();
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
      <SelectField
        label={words.reason}
        value={reason}
        onChange={(event) => setReason(event.target.value as CancelReason)}
        options={CANCEL_REASONS.map((value) => ({ value, label: words.reasons[value] }))}
      />
      <SaveBar pending={pending} error={error} label={words.cancel} />
    </form>
  );
}

export function AppointmentRow({
  book,
  appointment,
  withDay = false,
}: {
  book: Book;
  appointment: Appointment;
  /** For a list that spans days or doctors. */
  withDay?: boolean;
}) {
  const { locale, t } = useI18n();
  const words = t.appointments;
  const [open, setOpen] = useState<'move' | 'cancel'>();
  const mark = useSave(book.changed);
  const { patient, status, problem, date, time } = appointment;
  const now = momentInIndia(new Date());
  const booked = status === 'booked';
  const name = patient.fullName;
  const close = () => setOpen(undefined);
  const when = `${formatDate(locale, date)}, ${time}`;

  async function noShow(value: boolean) {
    const body = { ...seenOf(appointment), noShow: value };
    if (!(await mark.save('/api/appointments/mark', body))) book.changed();
  }

  return (
    <li
      aria-label={`${time} ${name}`}
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
    >
      <div className="min-w-0">
        <p className="font-medium">
          <span className="font-mono">{withDay ? when : time}</span>{' '}
          <a className="ck-user-text underline" href={patientHref(patient.id)}>
            {name}
          </a>
        </p>
        <p className="ck-user-text text-muted">
          {[showPhone(patient.phone), withDay ? doctorName(book, appointment.staffId) : '']
            .filter(Boolean)
            .join(' · ')}
        </p>
        {status === 'no_show' && <p className="text-warning">{words.notAttended}</p>}
        {status === 'attended' && <p className="text-muted">{words.attended}</p>}
        {problem && <p className="text-warning">{words.problems[problem]}</p>}
        {mark.error && (
          <p role="alert" className="text-danger">
            {mark.error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {booked && book.may.mark && hasPassed(appointment, now) && (
          <Button variant="quiet" pending={mark.pending} onClick={() => void noShow(true)}>
            {words.markNoShow}
          </Button>
        )}
        {status === 'no_show' && book.may.mark && (
          <Button variant="quiet" pending={mark.pending} onClick={() => void noShow(false)}>
            {words.undoNoShow}
          </Button>
        )}
        {booked && date >= now.date && book.may.move && (
          <Dialog
            title={words.moveTitle(name)}
            description={words.movingFrom(when)}
            open={open === 'move'}
            onOpenChange={(next) => setOpen(next ? 'move' : undefined)}
            trigger={<Button>{words.move}</Button>}
          >
            <MoveForm book={book} appointment={appointment} onDone={close} />
          </Dialog>
        )}
        {booked && date >= now.date && book.may.cancel && (
          <Dialog
            title={words.cancelTitle(name)}
            description={words.cancelling(when)}
            open={open === 'cancel'}
            onOpenChange={(next) => setOpen(next ? 'cancel' : undefined)}
            trigger={<Button variant="quiet">{words.cancel}</Button>}
          >
            <CancelForm book={book} appointment={appointment} onDone={close} />
          </Dialog>
        )}
      </div>
    </li>
  );
}
