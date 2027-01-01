/**
 * The desk's start page: how the day stands with each doctor, and who is booked and not yet here.
 * Read as the queue is (D063): with the hub out of reach what is shown stays, marked as earlier.
 */
import type { Appointment, PublicSite, Queue, QueueEntry } from '@clinickel/contracts';
import {
  doctorSummary,
  momentInIndia,
  QUEUE_PERMISSIONS,
  type DeskDay,
  type StaffRole,
} from '@clinickel/core';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, SelectField, StatTile } from '@clinickel/ui';
import { useOutbox } from '../device/outbox.ts';
import { allows } from '../patients/allows.ts';
import { hrefFor, patientHref } from '../shell/routes.ts';
import { SaidLine } from './SaidLine.tsx';
import { useCheckIn } from './useCheckIn.ts';
import { useDesk, type Doctor } from './useDesk.ts';
import { useSlipPrinter } from './useSlipPrinter.tsx';

function DoctorCard({ doctor, day }: { doctor: Doctor; day: DeskDay }) {
  const words = useI18n().t.day;
  const tokens = useI18n().t.tokens;
  const who = (entry: QueueEntry | null) =>
    entry ? `${tokens.token(entry.number)} · ${entry.patient.fullName}` : words.nobody;
  const urgent = day.next && day.next.priority !== 'none' ? day.next.priority : undefined;
  return (
    <section
      aria-label={doctor.fullName}
      className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="ck-user-text text-heading">{doctor.fullName}</h2>
      <p className="ck-user-text">
        <span className="text-muted">{words.withDoctor}</span> {who(day.withDoctor)}
      </p>
      <p className="ck-user-text">
        <span className="text-muted">{words.next}</span> {who(day.next)}
        {urgent && (
          <span className={urgent === 'emergency' ? 'text-danger' : 'text-warning'}>
            {' '}
            · {tokens.priority.levels[urgent]}
          </span>
        )}
      </p>
      <p>{words.counts(day.waiting, day.seen, day.notArrived.length)}</p>
      {day.emergencies > 0 && (
        <p className="font-medium text-danger">{words.emergencies(day.emergencies)}</p>
      )}
      {day.elderly > 0 && <p className="text-warning">{words.elderly(day.elderly)}</p>}
    </section>
  );
}

function Day({
  queue,
  doctors,
  roles,
  branchId,
  clinic,
  branch,
  site,
  changed,
}: {
  queue: Queue;
  doctors: readonly Doctor[];
  roles: readonly StaffRole[];
  branchId: string;
  clinic: string;
  branch: string;
  site: PublicSite | undefined;
  changed: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.day;
  const checkIn = useCheckIn(branchId, queue.date, changed);
  const printer = useSlipPrinter({ clinic, branch, site });
  const { entries: outbox } = useOutbox();
  const kept = outbox.filter(
    (one) =>
      one.path === '/api/queue/check-in' &&
      one.status === 'waiting' &&
      one.body.branchId === branchId,
  ).length;

  const days = doctors
    .map((doctor) => ({
      doctor,
      day: doctorSummary(doctor.staffId, queue.entries, queue.expected),
    }))
    // A doctor who has left the clinic may still have people waiting.
    .filter(
      ({ doctor, day }) =>
        doctor.active || day.waiting + day.seen + day.left > 0 || day.withDoctor !== null,
    );
  const total = (of: (day: DeskDay) => number) =>
    String(days.reduce((sum, { day }) => sum + of(day), 0));
  const expected = [...queue.expected].sort((a, b) => a.time.localeCompare(b.time));
  const now = momentInIndia(new Date()).time;
  const nameOf = (staffId: string) =>
    doctors.find((one) => one.staffId === staffId)?.fullName ?? '';
  const mayGive = queue.issuedHere && allows(roles, QUEUE_PERMISSIONS.checkIn);

  const arrived = (one: Appointment) =>
    void checkIn.give({
      patientId: one.patient.id,
      name: one.patient.fullName,
      language: one.patient.preferredLanguage,
      staffId: one.staffId,
      doctor: nameOf(one.staffId),
      appointmentTime: one.time,
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted">{formatDate(locale, queue.date)}</p>
        <a className="underline" href={hrefFor('queue')}>
          {words.openQueue}
        </a>
      </div>
      {!queue.issuedHere && <p className="text-warning">{t.tokens.readOnly}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label={words.notHere} value={String(queue.expected.length)} />
        <StatTile label={words.waiting} value={total((day) => day.waiting)} />
        <StatTile label={words.seen} value={total((day) => day.seen)} />
        <StatTile label={words.left} value={total((day) => day.left)} />
      </div>
      <SaidLine said={checkIn.said} print={printer.print} />
      {kept > 0 && <p className="text-warning">{words.kept(kept)}</p>}
      {days.length === 0 ? (
        <p className="text-muted">{t.tokens.noDoctors}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {days.map(({ doctor, day }) => (
            <DoctorCard key={doctor.staffId} doctor={doctor} day={day} />
          ))}
        </div>
      )}
      <section aria-label={t.tokens.expected} className="flex flex-col gap-2">
        <h2 className="text-heading">{t.tokens.expected}</h2>
        {expected.length === 0 && <p className="text-muted">{words.nobodyExpected}</p>}
        <ul className="flex flex-col gap-2">
          {expected.map((one) => (
            <li
              key={one.id}
              aria-label={`${one.time} ${one.patient.fullName}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  <span className="font-mono">{one.time}</span>{' '}
                  <a className="ck-user-text underline" href={patientHref(one.patient.id)}>
                    {one.patient.fullName}
                  </a>
                </p>
                <p className="ck-user-text text-muted">{nameOf(one.staffId)}</p>
                {one.time < now && <p className="text-warning">{words.timePassed}</p>}
              </div>
              {mayGive && (
                <Button
                  aria-label={t.tokens.arrivedNamed(one.patient.fullName)}
                  pending={checkIn.pending}
                  onClick={() => arrived(one)}
                >
                  {t.tokens.arrived}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {printer.sheet}
    </div>
  );
}

export function DayView({ roles }: { roles: readonly StaffRole[] }) {
  const { t } = useI18n();
  const words = t.tokens;
  const desk = useDesk(roles);
  return (
    <DataView
      state={desk.state}
      isEmpty={() => false}
      empty={{ title: words.empty }}
      onRetry={desk.retry}
    >
      {(data) => (
        <div className="flex flex-col gap-4">
          {desk.branches.length > 1 && (
            <SelectField
              label={words.branch}
              value={data.branchId}
              onChange={(event) => desk.setBranch(event.target.value)}
              options={desk.branches.map((one) => ({ value: one.id, label: one.name }))}
            />
          )}
          {desk.queue && (
            <Day
              key={data.branchId}
              {...data}
              queue={desk.queue}
              roles={roles}
              site={desk.site}
              changed={desk.refresh}
            />
          )}
        </div>
      )}
    </DataView>
  );
}
