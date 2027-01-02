/**
 * WhatsApp with no account: every patient's phone is kept in memory and can be worked by hand
 * (the on-screen phone) or by a test. Either end can lose its internet.
 */
import { randomUUID } from 'node:crypto';
import {
  contentProblem,
  REPLY_WINDOW_MS,
  WhatsAppError,
  type InboundContent,
  type OutboundContent,
  type WhatsApp,
  type WhatsAppEvent,
  type WhatsAppEventHandler,
} from './whatsapp.ts';

/** Only this much is remembered. */
const KEPT_CHATS = 50;
const KEPT_MESSAGES = 100;
const KEPT_EVENTS = 200;

/** `offline` is a phone with no signal. */
export type PhoneState = 'online' | 'offline' | 'no_whatsapp';

/**
 * `waiting` has not left the patient's phone. `sent` is with WhatsApp but has not reached the
 * phone. The rest are as WhatsApp's ticks.
 */
export type TickState = 'waiting' | 'sent' | 'delivered' | 'read' | 'failed';

export type SimulatedMessage = { id: string; at: string; status: TickState } & (
  { from: 'clinic'; content: OutboundContent } | { from: 'patient'; content: InboundContent }
);

export interface SimulatedChat {
  phone: string;
  phoneState: PhoneState;
  /** Oldest first, including what has not reached the other end. */
  messages: readonly SimulatedMessage[];
  /** Until when the clinic may write freely; null when only a template may be sent. */
  windowOpenUntil: string | null;
}

/** A conversation that already happened, for a clinic that starts with some. */
export interface PastMessage {
  phone: string;
  minutesAgo: number;
  message:
    { from: 'clinic'; content: OutboundContent } | { from: 'patient'; content: InboundContent };
}

/** What the patient does with their phone. A tap names the clinic's message and the choice. */
export type PatientAction =
  Exclude<InboundContent, { type: 'reply' }> | { type: 'tap'; messageId: string; choiceId: string };

export interface WhatsAppSimulator extends WhatsApp {
  /** Most recently used first. */
  chats(): SimulatedChat[];
  chat(phone: string): SimulatedChat;
  /** Throws `WhatsAppError` when the tap matches nothing or there is no WhatsApp on the phone. */
  patientDoes(phone: string, action: PatientAction): void;
  /** The patient looks at the conversation. */
  patientReads(phone: string): void;
  setPhone(phone: string, state: PhoneState): void;
  /** As when the clinic's internet is down: sending fails and events are held. */
  setOffline(offline: boolean): void;
  offline(): boolean;
  /** Resolves when every event that can be handed over has been. */
  settled(): Promise<void>;
}

interface Chat {
  phoneState: PhoneState;
  messages: SimulatedMessage[];
  /** When the patient's last message reached WhatsApp. */
  heardAt: number | undefined;
  usedAt: number;
}

export function createWhatsAppSimulator({
  now = () => new Date(),
  history = [],
}: { now?: () => Date; history?: readonly PastMessage[] } = {}): WhatsAppSimulator {
  const chats = new Map<string, Chat>();
  const handlers = new Set<WhatsAppEventHandler>();
  const events: WhatsAppEvent[] = [];
  let offline = false;
  let delivering = Promise.resolve();

  async function drain() {
    while (!offline && handlers.size > 0) {
      const event = events[0];
      if (!event) return;
      try {
        for (const handler of handlers) await handler(event);
      } catch {
        // Kept, and given again at the next chance, as WhatsApp redelivers.
        return;
      }
      if (events[0] === event) events.shift();
    }
  }
  // One at a time and in order. Nothing here waits for it, so a handler may itself send.
  const deliver = () => {
    delivering = delivering.then(drain);
  };
  const emit = (event: WhatsAppEvent) => {
    events.push(event);
    if (events.length > KEPT_EVENTS) events.shift();
    deliver();
  };

  function chatOf(phone: string): Chat {
    let chat = chats.get(phone);
    if (!chat) {
      chat = { phoneState: 'online', messages: [], heardAt: undefined, usedAt: 0 };
      chats.set(phone, chat);
      if (chats.size > KEPT_CHATS) {
        const [oldest] = [...chats]
          .filter(([other]) => other !== phone)
          .sort((a, b) => a[1].usedAt - b[1].usedAt);
        if (oldest) chats.delete(oldest[0]);
      }
    }
    return chat;
  }

  function add(chat: Chat, message: SimulatedMessage) {
    chat.messages.push(message);
    if (chat.messages.length > KEPT_MESSAGES) chat.messages.shift();
    chat.usedAt = now().getTime();
  }

  const report = (
    phone: string,
    message: SimulatedMessage,
    status: 'delivered' | 'read' | 'failed',
  ) => {
    message.status = status;
    emit({
      kind: 'status',
      messageId: message.id,
      to: phone,
      at: now().toISOString(),
      status,
      ...(status === 'failed' && { reason: 'not_on_whatsapp' as const }),
    });
  };

  const arrive = (phone: string, chat: Chat, message: SimulatedMessage & { from: 'patient' }) => {
    message.status = 'delivered';
    chat.heardAt = now().getTime();
    emit({
      kind: 'message',
      id: message.id,
      from: phone,
      at: message.at,
      content: message.content,
    });
  };

  const openUntil = (chat: Chat) =>
    chat.heardAt !== undefined && chat.heardAt + REPLY_WINDOW_MS > now().getTime()
      ? new Date(chat.heardAt + REPLY_WINDOW_MS).toISOString()
      : null;

  const view = (phone: string, chat: Chat | undefined): SimulatedChat => ({
    phone,
    phoneState: chat?.phoneState ?? 'online',
    messages: (chat?.messages ?? []).map((message) => ({ ...message })),
    windowOpenUntil: chat ? openUntil(chat) : null,
  });

  for (const past of [...history].sort((a, b) => b.minutesAgo - a.minutesAgo)) {
    const at = now().getTime() - past.minutesAgo * 60_000;
    const chat = chatOf(past.phone);
    chat.messages.push({
      ...past.message,
      id: randomUUID(),
      at: new Date(at).toISOString(),
      status: past.message.from === 'clinic' ? 'read' : 'delivered',
    });
    if (past.message.from === 'patient') chat.heardAt = at;
    chat.usedAt = at;
  }

  return {
    async send({ to, content }) {
      if (offline) throw new WhatsAppError('unreachable', 'No network');
      if (!/^\+\d{8,15}$/.test(to)) throw new WhatsAppError('invalid', 'Not a phone number');
      const problem = contentProblem(content);
      if (problem) throw new WhatsAppError('invalid', problem);
      const chat = chatOf(to);
      if (content.type !== 'template' && !openUntil(chat)) {
        throw new WhatsAppError('window_closed', 'Only a template may be sent now');
      }
      const message: SimulatedMessage = {
        id: randomUUID(),
        at: now().toISOString(),
        status: 'sent',
        from: 'clinic',
        content,
      };
      add(chat, message);
      if (chat.phoneState === 'online') report(to, message, 'delivered');
      else if (chat.phoneState === 'no_whatsapp') report(to, message, 'failed');
      return { id: message.id };
    },

    subscribe(handler) {
      handlers.add(handler);
      deliver();
      return () => {
        handlers.delete(handler);
      };
    },

    chats: () =>
      [...chats]
        .sort((a, b) => b[1].usedAt - a[1].usedAt)
        .map(([phone, chat]) => view(phone, chat)),
    chat: (phone) => view(phone, chats.get(phone)),

    patientDoes(phone, action) {
      const chat = chatOf(phone);
      if (chat.phoneState === 'no_whatsapp') {
        throw new WhatsAppError('invalid', 'This phone has no WhatsApp');
      }
      let content: InboundContent;
      if (action.type === 'tap') {
        const tapped = chat.messages.find(
          (message) => message.id === action.messageId && message.from === 'clinic',
        );
        const choice = tapped && choicesOf(tapped).find((one) => one.id === action.choiceId);
        if (!choice || tapped.status === 'sent') {
          throw new WhatsAppError('invalid', 'No such choice on this phone');
        }
        content = { type: 'reply', id: choice.id, title: choice.title, replyTo: tapped.id };
      } else content = action;
      const message = {
        id: randomUUID(),
        at: now().toISOString(),
        status: 'waiting' as TickState,
        from: 'patient' as const,
        content,
      };
      add(chat, message);
      if (chat.phoneState === 'online') arrive(phone, chat, message);
    },

    patientReads(phone) {
      const chat = chats.get(phone);
      if (chat?.phoneState !== 'online') return;
      for (const message of chat.messages) {
        if (message.from === 'clinic' && message.status === 'delivered') {
          report(phone, message, 'read');
        }
      }
    },

    setPhone(phone, state) {
      const chat = chatOf(phone);
      chat.phoneState = state;
      if (state === 'offline') return;
      for (const message of chat.messages) {
        if (message.from === 'clinic' && message.status === 'sent') {
          report(phone, message, state === 'online' ? 'delivered' : 'failed');
        } else if (message.from === 'patient' && message.status === 'waiting') {
          if (state === 'online') arrive(phone, chat, message);
        }
      }
    },

    setOffline(value) {
      offline = value;
      deliver();
    },
    offline: () => offline,
    settled: () => delivering,
  };
}

/** What can be tapped on a message. */
function choicesOf(message: SimulatedMessage) {
  if (message.from !== 'clinic') return [];
  const { content } = message;
  if (content.type === 'list') return content.rows;
  if (content.type === 'buttons' || content.type === 'template') return content.buttons ?? [];
  return [];
}
