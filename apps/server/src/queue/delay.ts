/**
 * Telling patients that a doctor is late. A person at the clinic says so; the server works out who
 * is expected, keeps one message each, and hands them to the message service one by one.
 */
import {
  delaysInput,
  tellDelayInput,
  type DelayRecipient,
  type Delays,
  type DelaySession,
} from '@clinickel/contracts';
import {
  AppError,
  DELAY_PERMISSIONS as may,
  delayMessageExpiry,
  delayText,
  holidayOn,
  inSession,
  momentInIndia,
  newId,
  seemsLate,
  sessionsToTell,
  tellsTokens,
  weekdayOf,
} from '@clinickel/core';
import {
  appointmentsOn,
  currentPatientsById,
  delayMessagesOf,
  delayNoticesOn,
  findClinic,
  insertDelayMessages,
  insertDelayNotice,
  listBranches,
  listMemberships,
  queueOn,
  updateDelayMessage,
  type DelayMessageRow,
  type DelayNoticeRow,
  type PatientRow,
  type TenantTx,
} from '@clinickel/db';
import { readTimetable } from '../appointments/book.ts';
import { consentOf } from '../consent/standing.ts';
import { holdPatients } from '../patients/commands.ts';
import { defineCommand, defineQuery } from '../pipeline/command.ts';
import { checkDoctorHere, issuesTokens } from './commands.ts';
import { newlyViewed } from './queries.ts';

/** What the day holds at one branch, for working out who is expected. */
async function dayAt(tx: TenantTx, branchId: string, date: string) {
  const { schedules, holidays } = await readTimetable(tx, date);
  const tokens = await queueOn(tx, branchId, date);
  const booked = (await appointmentsOn(tx, branchId, date)).filter(
    (one) => one.status === 'booked',
  );
  const notices = await delayNoticesOn(tx, branchId, date);
  const messages = await delayMessagesOf(
    tx,
    notices.map((notice) => notice.id),
  );
  const patients = await currentPatientsById(tx, [
    ...new Set([...tokens, ...booked, ...messages].map((row) => row.patientId)),
  ]);
  const patientOf = (id: string): PatientRow => {
    const patient = patients.get(id);
    if (!patient) throw new Error('An expected visit has no patient');
    return patient;
  };
  const sessionsOf = (staffId: string) =>
    holidayOn(holidays, date, branchId, staffId)
      ? []
      : schedules
          .filter((one) => one.branchId === branchId && one.staffId === staffId)
          .flatMap((one) => one.sessions.filter((session) => session.day === weekdayOf(date)));
  return { tokens, booked, notices, messages, patientOf, sessionsOf };
}

type Day = Awaited<ReturnType<typeof dayAt>>;

interface Expected {
  /** The current record. */
  patient: PatientRow;
  appointmentId: string | null;
  queueEntryId: string | null;
  appointmentTime: string | null;
  number: number | null;
}

/**
 * Who one session of a doctor's is still to see: those booked and not arrived, and those holding
 * a token who have not been called even to vitals. `starts` is null on a day without sessions.
 */
function expectedIn(day: Day, staffId: string, starts: string | null, now: string) {
  const sessions = day.sessionsOf(staffId);
  const session = sessions.find((one) => one.starts === starts);
  const booked: Expected[] = day.booked
    .filter((one) => one.membershipId === staffId && (!session || inSession(one.time, session)))
    .map((one) => ({
      patient: day.patientOf(one.patientId),
      appointmentId: one.id,
      queueEntryId: null,
      appointmentTime: one.time,
      number: null,
    }));
  const holding = !session || tellsTokens(sessions, session, now);
  const waiting: Expected[] = day.tokens
    .filter((one) => holding && one.membershipId === staffId && one.status === 'waiting')
    .map((one) => ({
      patient: day.patientOf(one.patientId),
      appointmentId: null,
      queueEntryId: one.id,
      appointmentTime: null,
      number: one.number,
    }));
  return { booked, waiting };
}

/** One session's notices, and the messages of each patient in them, oldest first. */
function historyOf(day: Day, staffId: string, starts: string | null) {
  const notices = day.notices.filter(
    (one) => one.membershipId === staffId && one.session === starts,
  );
  const minutes = new Map(notices.map((notice) => [notice.id, notice.minutes]));
  const byPatient = new Map<string, DelayMessageRow[]>();
  for (const message of day.messages) {
    if (!minutes.has(message.noticeId)) continue;
    const key = day.patientOf(message.patientId).id;
    byPatient.set(key, [...(byPatient.get(key) ?? []), message]);
  }
  return { latest: notices.at(-1), minutes, byPatient };
}

function recipientsOf(day: Day, { byPatient, minutes }: ReturnType<typeof historyOf>) {
  return [...byPatient].flatMap(([patientId, messages]): DelayRecipient[] => {
    const message = messages.at(-1);
    if (!message) return [];
    const patient = day.patientOf(patientId);
    const token = day.tokens.find((one) => one.id === message.queueEntryId);
    const booking = day.booked.find((one) => one.id === message.appointmentId);
    return [
      {
        id: message.id,
        name: patient.fullName,
        phone: patient.phone,
        appointmentTime: booking?.time ?? null,
        number: token?.number ?? null,
        status: message.status,
        why: message.why,
        minutes: minutes.get(message.noticeId) ?? 0,
      },
    ];
  });
}

const told = (notice: DelayNoticeRow | undefined) =>
  notice ? { minutes: notice.minutes, at: notice.createdAt.toISOString() } : null;

export const readDelays = defineQuery({
  permission: may.list,
  input: delaysInput,
  async run({ tx, actor, input: { branchId } }) {
    const now = momentInIndia(new Date());
    const day = await dayAt(tx, branchId, now.date);
    const calls = (staffId: string) =>
      day.tokens.flatMap((one) =>
        one.membershipId === staffId && one.consultingAt
          ? [momentInIndia(one.consultingAt).time]
          : [],
      );
    const shown = new Set<string>();
    const doctors: Delays['doctors'] = [];
    for (const member of await listMemberships(tx)) {
      if (!member.active || !member.roles.includes('doctor')) continue;
      const all = day.sessionsOf(member.id);
      const open: ({ starts: string; ends: string } | null)[] = sessionsToTell(all, now.time);
      // A doctor without a week may still have tokens waiting.
      if (all.length === 0) open.push(null);
      const sessions = open.flatMap((session): DelaySession[] => {
        const starts = session?.starts ?? null;
        const expected = expectedIn(day, member.id, starts, now.time);
        const history = historyOf(day, member.id, starts);
        const recipients = recipientsOf(day, history);
        const booked = expected.booked.length;
        const waiting = expected.waiting.length;
        if (booked + waiting === 0 && !history.latest) return [];
        for (const patientId of history.byPatient.keys()) shown.add(patientId);
        return [
          {
            starts,
            ends: session?.ends ?? null,
            seemsLate:
              !history.latest && session !== null && seemsLate(session, now.time, calls(member.id)),
            booked,
            waiting,
            told: told(history.latest),
            recipients,
          },
        ];
      });
      if (sessions.length > 0) {
        doctors.push({ staffId: member.id, name: member.fullName, sessions });
      }
    }
    const result: Delays = { date: now.date, issuedHere: await issuesTokens(tx), doctors };
    return { result, viewed: await newlyViewed(tx, actor, [...shown], may.list.action) };
  },
});

export const tellDelay = defineCommand({
  permission: may.tell,
  input: tellDelayInput,
  async run({ tx, actor, input }) {
    const { branchId, staffId, date, minutes } = input;
    const starts = input.session;
    if (!(await issuesTokens(tx))) {
      throw new AppError('forbidden', 'Alerts are sent from the clinic’s hub.');
    }
    // One at a time with tokens and other alerts, so that nobody is told twice.
    await holdPatients(tx);
    const clock = new Date();
    const now = momentInIndia(clock);
    if (date !== now.date) {
      throw new AppError('validation_failed', 'An alert is only sent on the day itself.');
    }
    await checkDoctorHere(tx, branchId, staffId, date);
    const day = await dayAt(tx, branchId, date);
    const all = day.sessionsOf(staffId);
    const known =
      starts === null
        ? all.length === 0
        : sessionsToTell(all, now.time).some((one) => one.starts === starts);
    if (!known) throw new AppError('conflict', 'That session cannot be told about. Look again.');

    const history = historyOf(day, staffId, starts);
    const before = history.latest?.minutes;
    if (minutes === 0 && !before) {
      throw new AppError('conflict', 'Nobody has been told of a delay.');
    }
    const expected = expectedIn(day, staffId, starts, now.time);
    const everyone = [...expected.booked, ...expected.waiting];
    const recipients = everyone.filter(({ patient }) => {
      const earlier = history.byPatient.get(patient.id);
      // The same delay again is only for those who have arrived on the list since.
      if (before === minutes) return !earlier;
      if (minutes > 0) return true;
      // "On time again" is for those who heard otherwise, by message or by a call from the desk.
      return earlier?.some(
        (one) => one.status === 'sent' || one.why === 'no_consent' || one.why === 'expired',
      );
    });
    if (recipients.length === 0) {
      throw new AppError(
        'conflict',
        before === minutes ? 'Everyone expected has already been told.' : 'Nobody is to be told.',
      );
    }

    // What has not gone yet says the wrong thing now.
    if (before !== minutes) {
      for (const message of [...history.byPatient.values()].flat()) {
        if (message.status !== 'queued') continue;
        await updateDelayMessage(tx, message.id, { status: 'not_sent', why: 'superseded' });
      }
    }

    const clinic = await findClinic(tx);
    const branch = (await listBranches(tx)).find((one) => one.id === branchId);
    const doctor = (await listMemberships(tx)).find((one) => one.id === staffId);
    const notice = {
      id: newId(),
      clinicId: actor.clinicId,
      branchId,
      membershipId: staffId,
      date,
      session: starts,
      minutes,
    };
    await insertDelayNotice(tx, notice);

    const messages = [];
    for (const one of recipients) {
      const { purposes } = await consentOf(tx, one.patient, clock);
      const agreed = purposes.some((its) => its.purpose === 'messages' && its.state === 'given');
      messages.push({
        id: newId(),
        clinicId: actor.clinicId,
        noticeId: notice.id,
        patientId: one.patient.id,
        appointmentId: one.appointmentId,
        queueEntryId: one.queueEntryId,
        body: delayText(one.patient.preferredLanguage, {
          clinic: clinic?.name ?? '',
          phone: branch?.phone ?? '',
          doctor: doctor?.fullName ?? '',
          minutes,
          appointmentTime: one.appointmentTime,
          number: one.number,
        }),
        status: agreed ? ('queued' as const) : ('not_sent' as const),
        why: agreed ? null : ('no_consent' as const),
        expiresAt: delayMessageExpiry(date, one.appointmentTime, clock),
      });
    }
    await insertDelayMessages(tx, messages);

    const queued = messages.filter((one) => one.status === 'queued');
    return {
      result: { queued: queued.length, toPhone: messages.length - queued.length },
      audit: [
        {
          entityType: 'delay_notice',
          entityId: notice.id,
          after: { branchId, staffId, date, session: starts, minutes },
        },
        ...messages.map((one) => ({
          entityType: 'delay_message',
          entityId: one.id,
          after: { patientId: one.patientId, status: one.status, why: one.why },
        })),
      ],
      events: [{ type: 'delay.told', payload: { messageIds: queued.map((one) => one.id) } }],
    };
  },
});
