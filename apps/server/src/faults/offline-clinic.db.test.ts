/**
 * Phase 3's exit test: with the internet cut, three devices share patient changes through the hub;
 * on reconnection the hub and cloud match exactly.
 */
import { createSmsSimulator } from '@clinickel/adapters';
import { newId } from '@clinickel/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import { createAuth } from '../auth/service.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { syncOnce, type CloudLink } from '../sync/exchange.ts';
import { startSync } from '../sync/loop.ts';
import {
  clinicId,
  contents,
  edit,
  logEntries,
  newPatient,
  register,
  startPair,
} from '../sync/testing.ts';

let pair: Awaited<ReturnType<typeof startPair>>;
let hubApp: ReturnType<typeof createApp>;
const sms = createSmsSimulator();
const quiet = createLogger('error', () => {});

beforeAll(async () => {
  pair = await startPair();
  // A new hub fills itself from the cloud.
  await syncOnce(pair.hub.database, clinicId, pair.link);
  const auth = createAuth({ database: pair.hub.database, sms, logger: quiet });
  const config = loadConfig({ CLINICKEL_MODE: 'hub' });
  hubApp = createApp({ config, logger: quiet, api: { database: pair.hub.database, auth } });
});

afterAll(async () => {
  await pair.hub.database.close();
  await pair.cloud.database.close();
});

/** A browser of its own: it keeps its cookies and talks only to the hub. */
async function device(phone: string) {
  const cookies = new Map<string, string>();
  async function post<Answer>(path: string, body: object): Promise<Answer> {
    const response = await hubApp.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': newId(),
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      body: JSON.stringify(body),
    });
    for (const header of response.headers.getSetCookie()) {
      const [name = '', value = ''] = (header.split(';')[0] ?? '').split('=');
      cookies.set(name, value);
    }
    expect(response.status, path).toBe(200);
    return (await response.json()) as Answer;
  }
  await post('/api/auth/code', { phone });
  await post('/api/auth/verify', { phone, code: sms.sent().at(-1)?.text.slice(0, 6) });

  type Summary = { id: string; fullName: string; phone: string };
  return {
    async register(fullName: string, number: string) {
      const input = newPatient(fullName, number);
      const done = await post<{ result: { patientId: string } }>('/api/patients/register', input);
      return done.result.patientId;
    },
    async find(search: string) {
      const found = await post<{ patients: Summary[] }>('/api/patients/search', { search });
      return found.patients.map((patient) => patient.fullName);
    },
    async rename(patientId: string, fullName: string) {
      const { patient } = await post<{ patient: Record<string, unknown> }>(
        '/api/patients/profile',
        { patientId },
      );
      const seen = Object.fromEntries(
        Object.keys(newPatient('', ''))
          .filter((field) => field !== 'notDuplicates')
          .map((field) => [field, patient[field]]),
      );
      await post('/api/patients/update', { patientId, ...seen, fullName, seen });
    },
  };
}

describe('a clinic with the internet cut', () => {
  it('shares changes between three devices, and matches the cloud once it returns', async () => {
    // Demo staff: two receptionists and a doctor.
    const desk = await device('+915550000103');
    const secondDesk = await device('+915550000104');
    const doctor = await device('+915550000101');

    let cut = true;
    const through =
      <Args extends unknown[], Result>(call: (...args: Args) => Promise<Result>) =>
      (...args: Args) =>
        cut ? Promise.reject(new TypeError('fetch failed')) : call(...args);
    const cloudLink: CloudLink = {
      pull: through(pair.link.pull),
      push: through(pair.link.push),
      pullLog: through(pair.link.pullLog),
      pushLog: through(pair.link.pushLog),
    };
    const events: string[] = [];
    const logger = createLogger('info', (line) => events.push(line));
    const said = (event: string) => events.some((line) => line.includes(event));
    const sync = startSync({
      database: pair.hub.database,
      clinicId,
      cloud: cloudLink,
      logger,
      intervalMs: 50,
    });
    try {
      await vi.waitFor(() => expect(said('sync with the cloud failed')).toBe(true));

      const asha = await desk.register('Asha Outage', '5550009001');
      expect(await secondDesk.find('Asha Outage')).toEqual(['Asha Outage']);
      await doctor.rename(asha, 'Asha Renamed');
      expect(await desk.find('Asha Renamed')).toEqual(['Asha Renamed']);
      await secondDesk.register('Bela Outage', '5550009002');
      expect(await doctor.find('Bela Outage')).toEqual(['Bela Outage']);
      expect(await desk.find('Bela Outage')).toEqual(['Bela Outage']);

      // The cloud heard none of it, and had work of its own meanwhile.
      const inCloud = await pair.cloud.asOwner(
        `select 1 from patients where full_name like '%Outage' or full_name like '%Renamed'`,
      );
      expect(inCloud).toHaveLength(0);
      const online = await register(pair.cloud, 'Chitra Online', '5550009003');
      await edit(pair.cloud, online, { fullName: 'Chitra Booked' });

      cut = false;
      await vi.waitFor(() => expect(said('synced with the cloud')).toBe(true), 20_000);
    } finally {
      // Ends the round in hand, so that the databases are still when compared.
      await sync.stop();
    }

    expect(await doctor.find('Chitra Booked')).toEqual(['Chitra Booked']);
    // That search is in the hub's log now; one more round carries it.
    expect(await syncOnce(pair.hub.database, clinicId, pair.link)).toMatchObject({ held: 0 });

    const hub = await contents(pair.hub);
    expect(hub).toEqual(await contents(pair.cloud));
    expect(JSON.stringify(hub.patients)).toContain('Asha Renamed');
    expect(await logEntries(pair.hub)).toEqual(await logEntries(pair.cloud));
  });
});
