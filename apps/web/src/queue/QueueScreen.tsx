/**
 * Today's queue at one branch: giving tokens, and moving each patient from arrival to done. Read
 * from the hub and kept only in memory: with the hub out of reach what is on screen stays, marked
 * as earlier. Tokens asked for then wait on the device; steps are not saved.
 */
import type { PublicSite, Queue, QueueEntry } from '@clinickel/contracts';
import {
  DELAY_PERMISSIONS,
  isOpen,
  momentInIndia,
  QUEUE_PERMISSIONS,
  SCREEN_PERMISSIONS,
  type StaffRole,
} from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, SelectField } from '@clinickel/ui';
import { useState } from 'react';
import { useOutbox } from '../device/outbox.ts';
import { allows } from '../patients/allows.ts';
import type { SessionControls } from '../auth/session.ts';
import { patientHref } from '../shell/routes.ts';
import { GiveToken } from './GiveToken.tsx';
import { LateAlerts } from './LateAlerts.tsx';
import { ScreenDialog } from './ScreenDialog.tsx';
import { TokenRow } from './TokenRow.tsx';
import { useCheckIn } from './useCheckIn.ts';
import { useDesk, type Doctor } from './useDesk.ts';
import { useSlipPrinter, type SlipToken } from './useSlipPrinter.tsx';

/** The one with the doctor first, then the others in the order they are to be called. */
const ORDER = { consulting: 0, ready: 1, vitals: 1, waiting: 1, done: 2, left: 3 } as const;
const inOrder = (a: QueueEntry, b: QueueEntry) =>
  ORDER[a.status] - ORDER[b.status] || (a.turn ?? 0) - (b.turn ?? 0) || a.number - b.number;

function DoctorQueue({
  doctor,
  entries,
  canMove,
  canPrioritise,
  current,
  changed,
  site,
  print,
}: {
  site: PublicSite | undefined;
  print: ((token: SlipToken) => void) | undefined;
  doctor: Doctor;
  entries: QueueEntry[];
  canMove: boolean;
  canPrioritise: boolean;
  current: boolean;
  changed: () => void;
}) {
  const words = useI18n().t.tokens;
  const sorted = [...entries].sort(inOrder);
  const open = sorted.filter((one) => isOpen(one.status));
  const closed = sorted.filter((one) => !isOpen(one.status));
  const busy = open.some((one) => one.status === 'consulting');
  // Why no times are given is the same for everyone waiting for this doctor.
  const unsure = open.find((one) => one.wait && one.wait.state !== 'expected')?.wait?.state;
  const estimated = open.some((one) => one.wait?.state === 'expected');
  const row = (entry: QueueEntry) => (
    <TokenRow
      key={entry.id}
      entry={entry}
      canMove={canMove}
      canPrioritise={canPrioritise}
      busy={busy}
      current={current}
      changed={changed}
      site={site}
      print={
        print &&
        (() =>
          print({
            entryId: entry.id,
            number: entry.number,
            doctor: doctor.fullName,
            patientName: entry.patient.fullName,
            language: entry.patient.preferredLanguage,
            issuedAt: entry.checkedInAt,
            appointmentTime: entry.appointmentTime,
          }))
      }
    />
  );
  return (
    <section aria-label={doctor.fullName} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="ck-user-text text-heading">{doctor.fullName}</h2>
        <p className="text-muted">{words.count(open.length)}</p>
      </div>
      {open.some((one) => one.priority !== 'none') && (
        <p className="text-muted">{words.priority.rule}</p>
      )}
      {current && estimated && <p className="text-muted">{words.wait.mayChange}</p>}
      {current && unsure && unsure !== 'expected' && (
        <p className="text-muted">{words.wait.none[unsure]}</p>
      )}
      {open.length > 0 && <ul className="flex flex-col gap-2">{open.map(row)}</ul>}
      {closed.length > 0 && (
        <details>
          <summary className="min-h-control cursor-pointer">{words.closed(closed.length)}</summary>
          <ul className="mt-2 flex flex-col gap-2">{closed.map(row)}</ul>
        </details>
      )}
    </section>
  );
}

function Today({
  queue,
  doctors,
  filter,
  roles,
  branchId,
  current,
  changed,
  site,
  clinic,
  branch,
}: {
  clinic: string;
  branch: string;
  site: PublicSite | undefined;
  queue: Queue | undefined;
  doctors: readonly Doctor[];
  filter: string;
  roles: readonly StaffRole[];
  branchId: string;
  current: boolean;
  changed: () => void;
}) {
  const { t } = useI18n();
  const words = t.tokens;
  const { entries: waiting } = useOutbox();
  const printer = useSlipPrinter({ clinic, branch, site });
  // The server's day where it has answered, as this device's clock may be wrong.
  const date = queue?.date ?? momentInIndia(new Date()).date;
  const checkIn = useCheckIn(branchId, date, changed);
  const issuedHere = queue?.issuedHere ?? true;
  const mayGive = issuedHere && allows(roles, QUEUE_PERMISSIONS.checkIn);
  const mayMove = issuedHere && allows(roles, QUEUE_PERMISSIONS.move);
  const mayPrioritise = issuedHere && allows(roles, QUEUE_PERMISSIONS.prioritise);
  const wanted = (staffId: string) => !filter || staffId === filter;
  const expected = (queue?.expected ?? []).filter((one) => wanted(one.staffId));
  const pending = waiting.flatMap((entry) =>
    entry.path === '/api/queue/check-in' &&
    entry.status === 'waiting' &&
    entry.body.branchId === branchId &&
    wanted(entry.body.staffId)
      ? [entry]
      : [],
  );
  // A doctor who has left the clinic may still have people waiting.
  const shown = doctors.filter(
    (doctor) =>
      wanted(doctor.staffId) &&
      (doctor.active || queue?.entries.some((one) => one.staffId === doctor.staffId)),
  );
  const nameOf = (staffId: string) =>
    doctors.find((one) => one.staffId === staffId)?.fullName ?? '';

  return (
    <div className="flex flex-col gap-4">
      {!issuedHere && <p className="text-warning">{words.readOnly}</p>}
      {mayGive && (
        <GiveToken
          roles={roles}
          doctors={doctors.filter((one) => one.active)}
          preferred={filter}
          checkIn={checkIn}
          print={printer.print}
        />
      )}
      {pending.length > 0 && (
        <section aria-label={words.pending} className="flex flex-col gap-2">
          <h2 className="text-heading">{words.pending}</h2>
          <ul className="flex flex-col gap-2">
            {pending.map((entry) => (
              <li key={entry.key} className="rounded-lg border border-border px-3 py-2">
                <span className="ck-user-text font-medium">{entry.label}</span>{' '}
                <span className="text-muted">{nameOf(entry.body.staffId)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {queue && queue.entries.length === 0 && <p className="text-muted">{words.empty}</p>}
      {shown.map((doctor) => {
        const entries = queue?.entries.filter((one) => one.staffId === doctor.staffId) ?? [];
        return entries.length > 0 ? (
          <DoctorQueue
            key={doctor.staffId}
            doctor={doctor}
            entries={entries}
            canMove={mayMove}
            canPrioritise={mayPrioritise}
            current={current}
            changed={changed}
            site={site}
            print={mayGive ? printer.print : undefined}
          />
        ) : null;
      })}
      {expected.length > 0 && (
        <section aria-label={words.expected} className="flex flex-col gap-2">
          <h2 className="text-heading">{words.expected}</h2>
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
                </div>
                {mayGive && (
                  <Button
                    aria-label={words.arrivedNamed(one.patient.fullName)}
                    pending={checkIn.pending}
                    onClick={() =>
                      void checkIn.give({
                        patientId: one.patient.id,
                        name: one.patient.fullName,
                        language: one.patient.preferredLanguage,
                        appointmentTime: one.time,
                        staffId: one.staffId,
                        doctor: nameOf(one.staffId),
                      })
                    }
                  >
                    {words.arrived}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {printer.sheet}
    </div>
  );
}

export function QueueScreen({
  roles,
  staffId,
  signOut,
}: {
  roles: readonly StaffRole[];
  staffId: string;
  signOut: SessionControls['signOut'];
}) {
  const { t } = useI18n();
  const words = t.tokens;
  // A doctor starts with their own queue.
  const [filter, setFilter] = useState(roles.includes('doctor') ? staffId : '');
  const { state, retry, branches, setBranch, queue, current, refresh, site } = useDesk(roles);

  return (
    <DataView state={state} isEmpty={() => false} empty={{ title: words.empty }} onRetry={retry}>
      {({ doctors, branchId, clinic, branch }) => (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-3">
            {branches.length > 1 && (
              <SelectField
                label={words.branch}
                value={branchId}
                onChange={(event) => setBranch(event.target.value)}
                options={branches.map((one) => ({ value: one.id, label: one.name }))}
              />
            )}
            <SelectField
              label={words.filter}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              options={[
                { value: '', label: words.allDoctors },
                ...doctors
                  .filter((one) => one.active)
                  .map((one) => ({ value: one.staffId, label: one.fullName })),
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a className="underline" href={`#/door/${branchId}`}>
              {t.door.open}
            </a>
            {queue?.issuedHere && allows(roles, SCREEN_PERMISSIONS.add) && (
              <ScreenDialog key={branchId} branchId={branchId} signOut={signOut} />
            )}
          </div>
          {allows(roles, DELAY_PERMISSIONS.list) && (
            <LateAlerts key={`late-${branchId}`} branchId={branchId} filter={filter} />
          )}
          <Today
            key={branchId}
            site={site}
            clinic={clinic}
            branch={branch}
            queue={queue}
            doctors={doctors}
            filter={filter}
            roles={roles}
            branchId={branchId}
            current={current}
            changed={refresh}
          />
        </div>
      )}
    </DataView>
  );
}
