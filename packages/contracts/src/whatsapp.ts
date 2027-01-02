/** The on-screen patient's phone, which exists only with demo data (INTEGRATIONS "WhatsApp"). */
import { z } from 'zod';
import { mobileNumber } from './phone.ts';

/** What the on-screen phone may attach. WhatsApp itself takes more. */
export const MAX_PHONE_FILE_BYTES = 1024 * 1024;
export const MAX_PHONE_BODY = Math.ceil((MAX_PHONE_FILE_BYTES * 4) / 3) + 4 * 1024;

export const PHONE_STATES = ['online', 'offline', 'no_whatsapp'] as const;
export const SAMPLE_KINDS = ['text', 'buttons', 'list', 'document', 'template'] as const;
export const PHONE_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export const simChatInput = z.strictObject({ phone: mobileNumber });

export const simSendInput = z.strictObject({
  phone: mobileNumber,
  action: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('text'), text: z.string().trim().min(1).max(4096) }),
    z.strictObject({
      type: z.literal('tap'),
      messageId: z.uuid(),
      choiceId: z.string().min(1).max(200),
    }),
    z.strictObject({
      type: z.literal('file'),
      name: z.string().trim().min(1).max(200),
      mediaType: z.enum(PHONE_FILE_TYPES),
      data: z
        .base64()
        .min(1)
        .max(Math.ceil(MAX_PHONE_FILE_BYTES / 3) * 4),
    }),
  ]),
});

export const simPhoneStateInput = z.strictObject({
  phone: mobileNumber,
  state: z.enum(PHONE_STATES),
});
export const simClinicInput = z.strictObject({ offline: z.boolean() });
export const simSampleInput = z.strictObject({ phone: mobileNumber, kind: z.enum(SAMPLE_KINDS) });

export type SimPhoneState = (typeof PHONE_STATES)[number];
export type SimSampleKind = (typeof SAMPLE_KINDS)[number];

export interface SimPhones {
  clinicName: string;
  clinicOffline: boolean;
  phones: { phone: string; label: string | null; unread: number }[];
}

export interface SimMessage {
  id: string;
  from: 'clinic' | 'patient';
  at: string;
  status: 'waiting' | 'sent' | 'delivered' | 'read' | 'failed';
  /** The message's words, or a file's caption. */
  text: string;
  /** What can be tapped. */
  choices: { id: string; title: string; description?: string }[];
  /** The words on the button that opens a list; present only for a list. */
  listAction?: string;
  file?: { name: string; image: boolean };
  /** Approved wording, which may start a conversation. */
  template: boolean;
}

export interface SimChat {
  phoneState: SimPhoneState;
  /** What the patient's phone shows. */
  messages: SimMessage[];
  /** Sent by the clinic and not yet on the phone. */
  waiting: number;
  windowOpenUntil: string | null;
}

export interface SimSampled {
  outcome: 'sent' | 'window_closed' | 'unreachable';
}
