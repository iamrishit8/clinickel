import { createWhatsAppSimulator, demoWhatsAppHistory } from '@clinickel/adapters';
import type { SimChat, SimPhones } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';

const base = '/api/dev/whatsapp';
const shinde = '5550001000';
const gupta = '5550001001';

function setUp(simulator = createWhatsAppSimulator({ history: demoWhatsAppHistory() })) {
  const app = createApp({
    config: loadConfig({ CLINICKEL_MODE: 'hub' }),
    logger: createLogger('error'),
    whatsappSimulator: simulator,
  });
  const post = async (path: string, body: object) => {
    const response = await app.request(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as unknown };
  };
  const chat = async (phone: string) => (await post('/chat', { phone })).body as SimChat;
  return { app, simulator, post, chat };
}

describe('the on-screen phone’s routes', () => {
  it('are absent unless the simulator is given', async () => {
    const app = createApp({
      config: loadConfig({ CLINICKEL_MODE: 'hub' }),
      logger: createLogger('error'),
    });
    expect((await app.request(`${base}/phones`)).status).toBe(404);
  });

  it('list the demo families and what a phone shows', async () => {
    const { app, chat } = setUp();
    const phones = (await (await app.request(`${base}/phones`)).json()) as SimPhones;
    expect(phones.phones.map((one) => one.label)).toEqual([
      'Shinde family',
      'Gupta family',
      'Fernandes family',
    ]);
    expect((await chat(shinde)).messages).toHaveLength(2);
    expect((await chat(gupta)).windowOpenUntil).toBeNull();
  });

  it('carry a file from the phone and give it back only as a download', async () => {
    const { app, post, chat } = setUp();
    const data = Buffer.from('invented').toString('base64');
    const sent = await post('/send', {
      phone: gupta,
      action: { type: 'file', name: 'reading.png', mediaType: 'image/png', data },
    });
    expect(sent.status).toBe(200);
    const id = (await chat(gupta)).messages.at(-1)?.id ?? '';
    const file = await app.request(`${base}/file/${id}`);
    expect(file.headers.get('content-disposition')).toBe('attachment');
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(await file.text()).toBe('invented');
    const bad = await post('/send', {
      phone: gupta,
      action: { type: 'file', name: 'a.html', mediaType: 'text/html', data },
    });
    expect(bad.status).toBe(422);
  });

  it('say why a sample was not sent, and hide what has not reached the phone', async () => {
    const { post, chat } = setUp();
    expect((await post('/sample', { phone: gupta, kind: 'text' })).body).toEqual({
      outcome: 'window_closed',
    });
    await post('/phone-state', { phone: shinde, state: 'offline' });
    await post('/sample', { phone: shinde, kind: 'buttons' });
    expect(await chat(shinde)).toMatchObject({ waiting: 1, phoneState: 'offline' });
    expect((await chat(shinde)).messages).toHaveLength(2);
    await post('/phone-state', { phone: shinde, state: 'online' });
    expect((await chat(shinde)).messages).toHaveLength(3);

    await post('/clinic', { offline: true });
    expect((await post('/sample', { phone: shinde, kind: 'text' })).body).toEqual({
      outcome: 'unreachable',
    });
  });

  it('refuse a tap that matches nothing', async () => {
    const { post } = setUp();
    const tapped = await post('/send', {
      phone: shinde,
      action: { type: 'tap', messageId: crypto.randomUUID(), choiceId: 'yes' },
    });
    expect(tapped.status).toBe(409);
  });
});
