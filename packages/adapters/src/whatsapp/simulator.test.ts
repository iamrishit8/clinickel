import { describe, expect, it } from 'vitest';
import { DEMO_WHATSAPP_PHONES, demoWhatsAppHistory, sampleMessage } from './demo.ts';
import { createWhatsAppSimulator, type WhatsAppSimulator } from './simulator.ts';
import { contentProblem, WhatsAppError, type WhatsAppEvent } from './whatsapp.ts';

const phone = '+915550009999';
const text = (value: string) => ({ type: 'text' as const, text: value });

function setUp() {
  let time = Date.parse('2027-01-02T10:00:00Z');
  const simulator = createWhatsAppSimulator({ now: () => new Date(time) });
  const events: WhatsAppEvent[] = [];
  simulator.subscribe(async (event) => {
    events.push(event);
  });
  const later = (hours: number) => (time += hours * 3_600_000);
  return { simulator, events, later };
}
const ticks = (simulator: WhatsAppSimulator) =>
  simulator.chat(phone).messages.map((message) => message.status);
const summary = (events: WhatsAppEvent[]) =>
  events.map((event) => (event.kind === 'status' ? event.status : event.content.type));

describe('the WhatsApp simulator', () => {
  it('allows free messages only for a day after the patient writes', async () => {
    const { simulator, later } = setUp();
    const send = () => simulator.send({ to: phone, content: text('Hello') });
    await expect(send()).rejects.toMatchObject({ reason: 'window_closed' });
    await simulator.send({ to: phone, content: sampleMessage('template') });

    simulator.patientDoes(phone, text('Hi'));
    await send();
    later(25);
    await expect(send()).rejects.toMatchObject({ reason: 'window_closed' });
    expect(simulator.chat(phone).windowOpenUntil).toBeNull();
  });

  it('reports delivery and reading, and brings back what was tapped', async () => {
    const { simulator, events } = setUp();
    simulator.patientDoes(phone, text('Hi'));
    const { id } = await simulator.send({ to: phone, content: sampleMessage('list') });
    simulator.patientReads(phone);
    simulator.patientDoes(phone, { type: 'tap', messageId: id, choiceId: '1030' });
    await simulator.settled();

    expect(summary(events)).toEqual(['text', 'delivered', 'read', 'reply']);
    expect(events.at(-1)).toMatchObject({
      from: phone,
      content: { id: '1030', title: '10:30 am', replyTo: id },
    });
    expect(() => {
      simulator.patientDoes(phone, { type: 'tap', messageId: id, choiceId: 'other' });
    }).toThrow(WhatsAppError);
  });

  it('holds messages both ways while the phone has no signal', async () => {
    const { simulator, events } = setUp();
    simulator.patientDoes(phone, text('Hi'));
    simulator.setPhone(phone, 'offline');
    await simulator.send({ to: phone, content: text('Your token is 4') });
    simulator.patientDoes(phone, text('Are you there?'));
    simulator.patientReads(phone);
    await simulator.settled();
    expect(ticks(simulator)).toEqual(['delivered', 'sent', 'waiting']);
    expect(summary(events)).toEqual(['text']);

    simulator.setPhone(phone, 'online');
    await simulator.settled();
    expect(ticks(simulator)).toEqual(['delivered', 'delivered', 'delivered']);
    expect(summary(events)).toEqual(['text', 'delivered', 'text']);
  });

  it('refuses to send with no internet and keeps what arrives until it returns', async () => {
    const { simulator, events } = setUp();
    simulator.setOffline(true);
    simulator.patientDoes(phone, text('Hi'));
    await expect(simulator.send({ to: phone, content: text('Hello') })).rejects.toMatchObject({
      reason: 'unreachable',
    });
    await simulator.settled();
    expect(events).toEqual([]);

    simulator.setOffline(false);
    await simulator.settled();
    expect(summary(events)).toEqual(['text']);
  });

  it('gives an event again, in order, when handling it failed', async () => {
    const simulator = createWhatsAppSimulator();
    const seen: string[] = [];
    let broken = true;
    simulator.patientDoes(phone, text('before anyone listened'));
    simulator.subscribe(async (event) => {
      if (broken) throw new Error('database away');
      if (event.kind === 'message' && event.content.type === 'text') seen.push(event.content.text);
    });
    await simulator.settled();
    broken = false;
    simulator.patientDoes(phone, text('after'));
    await simulator.settled();
    expect(seen).toEqual(['before anyone listened', 'after']);
  });

  it('reports a number with no WhatsApp as failed', async () => {
    const { simulator, events } = setUp();
    simulator.setPhone(phone, 'no_whatsapp');
    await simulator.send({ to: phone, content: sampleMessage('template') });
    await simulator.settled();
    expect(events).toMatchObject([{ status: 'failed', reason: 'not_on_whatsapp' }]);
    expect(() => {
      simulator.patientDoes(phone, text('Hi'));
    }).toThrow(WhatsAppError);
  });

  it('refuses what WhatsApp would refuse', async () => {
    const { simulator } = setUp();
    const button = (id: string, title = 'Yes') => ({ id, title });
    const refused = [
      text(' '),
      text('x'.repeat(4097)),
      {
        type: 'buttons' as const,
        text: 'q',
        buttons: ['1', '2', '3', '4'].map((id) => button(id)),
      },
      { type: 'buttons' as const, text: 'q', buttons: [button('1', 'x'.repeat(21))] },
      { type: 'buttons' as const, text: 'q', buttons: [button('1'), button('1')] },
    ];
    for (const content of refused) expect(contentProblem(content)).toBeDefined();
    await expect(simulator.send({ to: '98765', content: text('Hi') })).rejects.toMatchObject({
      reason: 'invalid',
    });
  });

  it('starts the demo with conversations, one of them past its day', () => {
    const simulator = createWhatsAppSimulator({ history: demoWhatsAppHistory() });
    const [shinde, gupta] = DEMO_WHATSAPP_PHONES;
    expect(simulator.chats()).toHaveLength(3);
    expect(simulator.chat(shinde?.phone ?? '').windowOpenUntil).not.toBeNull();
    expect(simulator.chat(gupta?.phone ?? '').windowOpenUntil).toBeNull();
    for (const chat of simulator.chats()) {
      for (const message of chat.messages) {
        if (message.from === 'clinic') expect(contentProblem(message.content)).toBeUndefined();
      }
    }
  });
});
