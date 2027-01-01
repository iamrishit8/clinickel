/**
 * Handing late-doctor alerts to the message service. The saved alert queues one job for each
 * message; a job is tried again until it is sent or no longer worth sending. A server stopped
 * between sending and recording it sends that one message twice.
 */
import type { Sms, TextMessage } from '@clinickel/adapters';
import { DELAY_NOT_SENT } from '@clinickel/contracts';
import { DELAY_PERMISSIONS as may } from '@clinickel/core';
import {
  currentPatientsById,
  findAppointment,
  findDelayMessage,
  findQueueEntry,
  updateDelayMessage,
  type Database,
  type DelayMessageRow,
  type SendJob,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { consentOf } from '../consent/standing.ts';
import type { Logger } from '../logger.ts';
import { defineCommand, execute } from '../pipeline/command.ts';
import type { EventHandlers } from '../pipeline/outbox.ts';
import { describeError } from '../redact.ts';

const told = z.object({ messageIds: z.array(z.uuid()) });

/** Queues the sending of what an alert saved. */
export const delayEvents = (database: Database): EventHandlers => ({
  'delay.told': [
    async (tx, event) => {
      for (const messageId of told.parse(event.payload).messageIds) {
        await database.jobs.enqueueSend(tx, { clinicId: event.clinicId, messageId });
      }
    },
  ],
});

const settle = defineCommand({
  permission: may.deliver,
  input: z.strictObject({
    messageId: z.uuid(),
    why: z.enum(DELAY_NOT_SENT).nullable(),
  }),
  async run({ tx, input: { messageId, why } }) {
    const found = await findDelayMessage(tx, messageId);
    if (!found) throw new Error('No such message');
    const status = why ? ('not_sent' as const) : ('sent' as const);
    // One that did go is recorded as sent, even if a newer alert replaced it meanwhile.
    if (!why || found.status === 'queued') {
      await updateDelayMessage(tx, messageId, { status, why });
    }
    return {
      result: null,
      audit: [
        {
          entityType: 'delay_message',
          entityId: messageId,
          before: { patientId: found.patientId, status: found.status, why: found.why },
          after: { patientId: found.patientId, status, why },
        },
      ],
    };
  },
});

/** The text to send, or why it is not to be sent after all. */
async function prepare(tx: TenantTx, message: DelayMessageRow, now: Date) {
  if (message.expiresAt <= now) return 'expired' as const;
  const patient = (await currentPatientsById(tx, [message.patientId])).get(message.patientId);
  if (!patient) return 'not_needed' as const;
  const { purposes } = await consentOf(tx, patient, now);
  if (!purposes.some((one) => one.purpose === 'messages' && one.state === 'given')) {
    return 'no_consent' as const;
  }
  // Someone who has since arrived, been called or cancelled needs no telling.
  const stillExpected = message.appointmentId
    ? (await findAppointment(tx, message.appointmentId))?.status === 'booked'
    : (await findQueueEntry(tx, message.queueEntryId ?? ''))?.status === 'waiting';
  if (!stillExpected) return 'not_needed' as const;
  return { to: patient.phone, text: message.body } satisfies TextMessage;
}

/** Rejects while the message service cannot be reached, so that the job is tried again. */
export async function deliverDelayMessage(
  { database, sms, logger }: { database: Database; sms: Sms; logger: Logger },
  { clinicId, messageId }: SendJob,
): Promise<void> {
  try {
    const ready = await database.withTenant(clinicId, async (tx) => {
      const message = await findDelayMessage(tx, messageId);
      return message?.status === 'queued' ? prepare(tx, message, new Date()) : undefined;
    });
    if (ready === undefined) return;
    const why = typeof ready === 'string' ? ready : null;
    if (typeof ready !== 'string') await sms.send(ready);
    await execute(database, settle, {
      actor: { kind: 'system', clinicId },
      input: { messageId, why },
    });
  } catch (error) {
    logger.warn('background job failed', { job: 'send', ...describeError(error) });
    // The queue stores what is thrown, and errors may quote a number or a name.
    // eslint-disable-next-line preserve-caught-error -- a cause would be stored too
    throw new Error('Message not sent');
  }
}
