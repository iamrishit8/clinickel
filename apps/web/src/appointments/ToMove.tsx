import type { Appointment } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { AppointmentRow } from './AppointmentRow.tsx';
import type { Book } from './book.ts';

/** Bookings that a changed week, a holiday or two sides booking apart have left without a place. */
export function ToMove({
  book,
  appointments,
  failed,
  onRetry,
}: {
  book: Book;
  appointments: Appointment[] | undefined;
  failed: boolean;
  onRetry: () => void;
}) {
  const words = useI18n().t.appointments;
  return (
    <div className="flex flex-col items-start gap-3">
      {failed && (
        <>
          <p role="alert" className="text-warning">
            {words.notChecked}
          </p>
          <Button onClick={onRetry}>{words.retry}</Button>
        </>
      )}
      {appointments?.length === 0 && !failed && <p className="text-muted">{words.nothingToMove}</p>}
      {appointments && appointments.length > 0 && (
        <ul aria-label={words.toMove} className="flex w-full flex-col gap-2">
          {appointments.map((one) => (
            <AppointmentRow key={one.id} book={book} appointment={one} withDay />
          ))}
        </ul>
      )}
    </div>
  );
}
