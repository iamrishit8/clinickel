/**
 * The patient's side of the WhatsApp simulator, worked from the on-screen phone. Nobody is signed
 * in: it is mounted only with demo data, which the configuration refuses in the cloud, so it only
 * ever holds invented people. Posts, so that phone numbers stay out of addresses.
 */
import {
  DEMO_WHATSAPP_NAME,
  DEMO_WHATSAPP_PHONES,
  sampleMessage,
  WhatsAppError,
  type PatientAction,
  type SimulatedMessage,
  type WhatsAppSimulator,
} from '@clinickel/adapters';
import {
  simChatInput,
  simClinicInput,
  simPhoneStateInput,
  simSampleInput,
  simSendInput,
  type SimChat,
  type SimMessage,
  type SimPhones,
  type SimSampled,
} from '@clinickel/contracts';
import { AppError } from '@clinickel/core';
import { Hono } from 'hono';
import type { AppEnv } from '../app.ts';
import { jsonBody } from '../http.ts';
import { parseInput } from '../validate.ts';

/** The clinic's messages reach a phone only once delivered. */
const onPhone = (message: SimulatedMessage) =>
  message.from === 'patient' || message.status === 'delivered' || message.status === 'read';

function shown(message: SimulatedMessage): SimMessage {
  const { id, from, at, status } = message;
  const base = { id, from, at, status, choices: [], template: false };
  const { content } = message;
  switch (content.type) {
    case 'text':
      return { ...base, text: content.text };
    case 'reply':
      return { ...base, text: content.title };
    case 'buttons':
      return { ...base, text: content.text, choices: content.buttons };
    case 'list':
      return { ...base, text: content.text, choices: content.rows, listAction: content.action };
    case 'template':
      return { ...base, text: content.preview, choices: content.buttons ?? [], template: true };
    case 'document':
    case 'image':
      return {
        ...base,
        text: content.caption ?? '',
        file: { name: content.file.name, image: content.type === 'image' },
      };
  }
}

function patientAction(action: ReturnType<typeof simSendInput.parse>['action']): PatientAction {
  if (action.type !== 'file') return action;
  const { name, mediaType, data } = action;
  return {
    type: mediaType === 'application/pdf' ? 'document' : 'image',
    file: { name, mediaType, data: Buffer.from(data, 'base64') },
  };
}

export function whatsAppSimulatorRoutes(whatsapp: WhatsAppSimulator) {
  const routes = new Hono<AppEnv>();

  function chat(phone: string): SimChat {
    const { phoneState, messages, windowOpenUntil } = whatsapp.chat(phone);
    return {
      phoneState,
      messages: messages.filter(onPhone).map(shown),
      waiting: messages.filter((message) => message.from === 'clinic' && message.status === 'sent')
        .length,
      windowOpenUntil,
    };
  }

  routes.get('/phones', (c) => {
    const chats = new Map(whatsapp.chats().map((one) => [one.phone, one]));
    const known = DEMO_WHATSAPP_PHONES.map(({ phone }) => phone);
    const others = [...chats.keys()].filter((phone) => !known.includes(phone));
    const phones = [...known, ...others].map((phone) => ({
      phone,
      label: DEMO_WHATSAPP_PHONES.find((one) => one.phone === phone)?.label ?? null,
      unread:
        chats
          .get(phone)
          ?.messages.filter(
            (message) => message.from === 'clinic' && message.status === 'delivered',
          ).length ?? 0,
    }));
    const answer: SimPhones = {
      clinicName: DEMO_WHATSAPP_NAME,
      clinicOffline: whatsapp.offline(),
      phones,
    };
    return c.json(answer);
  });

  routes.post('/chat', async (c) => {
    const { phone } = parseInput(simChatInput, await jsonBody(c));
    return c.json(chat(phone));
  });

  routes.post('/read', async (c) => {
    const { phone } = parseInput(simChatInput, await jsonBody(c));
    whatsapp.patientReads(phone);
    return c.json(chat(phone));
  });

  routes.post('/send', async (c) => {
    const { phone, action } = parseInput(simSendInput, await jsonBody(c));
    try {
      whatsapp.patientDoes(phone, patientAction(action));
    } catch (error) {
      if (!(error instanceof WhatsAppError)) throw error;
      throw new AppError('conflict', error.message);
    }
    return c.json(chat(phone));
  });

  routes.post('/phone-state', async (c) => {
    const { phone, state } = parseInput(simPhoneStateInput, await jsonBody(c));
    whatsapp.setPhone(phone, state);
    return c.json(chat(phone));
  });

  routes.post('/clinic', async (c) => {
    const { offline } = parseInput(simClinicInput, await jsonBody(c));
    whatsapp.setOffline(offline);
    return c.json({ offline });
  });

  routes.post('/sample', async (c) => {
    const { phone, kind } = parseInput(simSampleInput, await jsonBody(c));
    let outcome: SimSampled['outcome'] = 'sent';
    try {
      await whatsapp.send({ to: phone, content: sampleMessage(kind) });
    } catch (error) {
      if (!(error instanceof WhatsAppError) || error.reason === 'invalid') throw error;
      outcome = error.reason;
    }
    return c.json({ outcome } satisfies SimSampled);
  });

  routes.get('/file/:messageId', (c) => {
    const id = c.req.param('messageId');
    const message = whatsapp
      .chats()
      .flatMap((one) => one.messages)
      .find((one) => one.id === id);
    const content = message?.content;
    if (content?.type !== 'document' && content?.type !== 'image') {
      throw new AppError('not_found', 'Not found.');
    }
    // Always a download when opened: a file from a phone is never shown as a page of ours.
    return c.body(new Uint8Array(content.file.data), 200, {
      'content-type': content.file.mediaType,
      'content-disposition': 'attachment',
    });
  });

  return routes;
}
