import { createSmsSimulator } from '@clinickel/adapters';
import type { Identity, SessionState } from '@clinickel/contracts';
import { ACCESS_LIMITS, newId } from '@clinickel/core';
import { DEMO_CLINIC_ID, findBrokenAuditEntries, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { createAuth } from './service.ts';
import { totpCode, totpStep } from './totp.ts';

const OWNER = '5550000100';
const DOCTOR = '5550000101';
const DESK = '5550000103';

let test: TestDatabase;
let app: ReturnType<typeof createApp>;
const sms = createSmsSimulator();
let clock = new Date('2026-06-01T09:00:00Z').getTime();
const pass = (ms: number) => (clock += ms);
const MINUTE = 60_000;
const DAY = 86_400_000;

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const logger = createLogger('error', () => {});
  const auth = createAuth({ database: test.database, sms, logger, now: () => new Date(clock) });
  const config = loadConfig({ CLINICKEL_MODE: 'hub' });
  app = createApp({ config, logger, api: { database: test.database, auth } });
}, 60_000);
afterAll(() => test.database.close());
// Past every limit on codes to one number.
beforeEach(() => pass(2 * 60 * MINUTE));

/** A browser: it keeps cookies and sends them back. */
function browser() {
  const cookies = new Map<string, string>();
  async function send(path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await app.request(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const header of response.headers.getSetCookie()) {
      const [name = '', value = ''] = (header.split(';')[0] ?? '').split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  }
  const call = async <Result = { status: string }>(path: string, body?: unknown) =>
    (await send(path, body)).json() as Promise<Result>;
  return { cookies, send, call };
}
type Browser = ReturnType<typeof browser>;

const lastCode = () => sms.sent().at(-1)?.text.slice(0, 6) ?? '';
const notTheCode = () => (lastCode() === '000000' ? '111111' : '000000');

async function signIn(device: Browser, phone: string) {
  pass(MINUTE);
  await device.call('/api/auth/code', { phone });
  const result = await device.call<{ status: string; identity: Identity }>('/api/auth/verify', {
    phone,
    code: lastCode(),
  });
  expect(result.status).toBe('signed_in');
  return result.identity;
}

const session = (device: Browser) => device.call<SessionState>('/api/auth/session');

const pinIn = (device: Browser, who: Identity, pin: string) =>
  device.call('/api/auth/pin', { clinicId: who.clinicId, staffId: who.staffId, pin });

async function unlockOwner(device: Browser) {
  const { secret } = await device.call<{ secret: string }>('/api/auth/second-factor/set-up', {});
  const code = totpCode(secret, totpStep(new Date(clock)));
  expect(await device.call('/api/auth/second-factor/enter', { code })).toMatchObject({
    status: 'done',
  });
  return secret;
}

/** The demo owner's authenticator is added once; later tests remove it first. */
const forgetAuthenticators = () => test.asOwner('delete from second_factors');

describe('a code by text', () => {
  it('signs a staff member in and remembers them', async () => {
    const device = browser();
    const identity = await signIn(device, DESK);
    expect(identity).toMatchObject({
      clinicId: DEMO_CLINIC_ID,
      fullName: 'Sunita Jadhav',
      roles: ['receptionist'],
      secondFactor: 'not_needed',
      method: 'otp',
    });
    expect((await session(device)).identity?.staffId).toBe(identity.staffId);
    const [stored] = await test.asOwner<{ token_hash: string }>(
      'select token_hash from sessions order by started_at desc limit 1',
    );
    expect(device.cookies.get('clinickel_session')).not.toContain(stored?.token_hash);
  });

  it('keeps its cookies from scripts and other sites', async () => {
    const device = browser();
    await device.call('/api/auth/code', { phone: DESK });
    const response = await device.send('/api/auth/verify', { phone: DESK, code: lastCode() });
    for (const cookie of response.headers.getSetCookie()) {
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
    }
  });

  it('goes to staff only, and answers a stranger the same way', async () => {
    const before = sms.sent().length;
    const device = browser();
    expect(await device.call('/api/auth/code', { phone: '5550004444' })).toEqual({
      status: 'sent',
    });
    expect(sms.sent()).toHaveLength(before);
  });

  it('allows only a few guesses, then is no use even if right', async () => {
    const device = browser();
    await device.call('/api/auth/code', { phone: DESK });
    const code = lastCode();
    for (let guess = 0; guess < ACCESS_LIMITS.codeGuesses; guess++) {
      expect(await device.call('/api/auth/verify', { phone: DESK, code: notTheCode() })).toEqual({
        status: 'wrong_code',
      });
    }
    expect(await device.call('/api/auth/verify', { phone: DESK, code })).toEqual({
      status: 'expired',
    });
  });

  it('expires, works once and cannot be asked for without end', async () => {
    const device = browser();
    await device.call('/api/auth/code', { phone: DESK });
    expect(await device.call('/api/auth/code', { phone: DESK })).toEqual({ status: 'wait' });
    pass(ACCESS_LIMITS.codeLastsMs);
    expect(await device.call('/api/auth/verify', { phone: DESK, code: lastCode() })).toEqual({
      status: 'expired',
    });
    await signIn(device, DESK);
    expect(await device.call('/api/auth/verify', { phone: DESK, code: lastCode() })).toEqual({
      status: 'expired',
    });
  });

  it('says when it could not be sent, as with no internet', async () => {
    sms.setOffline(true);
    try {
      expect(await browser().call('/api/auth/code', { phone: DESK })).toEqual({
        status: 'not_sent',
      });
    } finally {
      sms.setOffline(false);
    }
  });

  it('asks which clinic when the number works at two', async () => {
    const other = newId();
    await test.asOwner(`insert into clinics (id, name) values ($1, 'Other Clinic')`, [other]);
    await test.asOwner(
      `insert into memberships (clinic_id, user_id, full_name, roles)
       select $1, id, 'Sunita J', array['receptionist'] from users where phone = '+915550000104'`,
      [other],
    );
    const device = browser();
    const phone = '5550000104';
    await device.call('/api/auth/code', { phone });
    const code = lastCode();
    const asked = await device.call('/api/auth/verify', { phone, code });
    expect(asked).toMatchObject({ status: 'choose_clinic' });
    expect(await device.call('/api/auth/verify', { phone, code, clinicId: other })).toMatchObject({
      status: 'signed_in',
      identity: { clinicName: 'Other Clinic' },
    });
  });

  it('takes writes only as JSON', async () => {
    const response = await browser().send(
      '/api/auth/code',
      { phone: DESK },
      { 'content-type': 'text/plain' },
    );
    expect(response.status).toBe(400);
  });
});

describe('switching people with a PIN', () => {
  it('works on a device where the person has signed in, with the internet down', async () => {
    const device = browser();
    const desk = await signIn(device, DESK);
    expect(await device.call('/api/auth/set-pin', { pin: '2580' })).toEqual({ status: 'saved' });
    const doctor = await signIn(device, DOCTOR);
    await device.call('/api/auth/set-pin', { pin: '1357' });

    sms.setOffline(true);
    try {
      expect((await session(device)).people.map((person) => person.fullName)).toEqual([
        'Dr. Arjun Deshpande',
        'Sunita Jadhav',
      ]);
      expect(await pinIn(device, desk, '2580')).toMatchObject({
        status: 'signed_in',
        identity: { staffId: desk.staffId, method: 'pin' },
      });
      expect((await session(device)).identity?.staffId).toBe(desk.staffId);
      expect(await pinIn(device, doctor, '2580')).toEqual({ status: 'wrong_pin' });
    } finally {
      sms.setOffline(false);
    }
  });

  it('does not work on another device', async () => {
    const device = browser();
    const desk = await signIn(device, DESK);
    await device.call('/api/auth/set-pin', { pin: '2580' });
    expect(await pinIn(browser(), desk, '2580')).toEqual({ status: 'unavailable' });
  });

  it('locks after wrong tries, until the number is proved again', async () => {
    const device = browser();
    const desk = await signIn(device, DESK);
    await device.call('/api/auth/set-pin', { pin: '2580' });
    for (let guess = 1; guess < ACCESS_LIMITS.pinGuesses; guess++) {
      expect(await pinIn(device, desk, '9631')).toEqual({ status: 'wrong_pin' });
    }
    expect(await pinIn(device, desk, '9631')).toEqual({ status: 'locked' });
    expect(await pinIn(device, desk, '2580')).toEqual({ status: 'locked' });
    await signIn(device, DESK);
    expect(await pinIn(device, desk, '2580')).toMatchObject({ status: 'signed_in' });
  });

  it('cannot set a guessable PIN, or change it from a PIN session', async () => {
    const device = browser();
    const desk = await signIn(device, DESK);
    expect(await device.call('/api/auth/set-pin', { pin: '1234' })).toEqual({
      status: 'too_simple',
    });
    await device.call('/api/auth/set-pin', { pin: '2580' });
    await pinIn(device, desk, '2580');
    expect(await device.call('/api/auth/set-pin', { pin: '1470' })).toEqual({
      status: 'sign_in_again',
    });
  });

  it('stops when the person signs out of the device for good', async () => {
    const device = browser();
    const desk = await signIn(device, DESK);
    await device.call('/api/auth/set-pin', { pin: '2580' });
    await device.call('/api/auth/end', { forget: true });
    expect((await session(device)).identity).toBeNull();
    expect(await pinIn(device, desk, '2580')).toEqual({ status: 'unavailable' });
  });
});

describe('sessions', () => {
  it('end after a long idle spell', async () => {
    const device = browser();
    await signIn(device, DESK);
    pass(ACCESS_LIMITS.sessionIdleMs);
    expect((await session(device)).identity).toBeNull();
  });

  it('are not kept alive by the app asking who is signed in', async () => {
    const device = browser();
    await signIn(device, DESK);
    pass(ACCESS_LIMITS.sessionIdleMs - MINUTE);
    expect((await session(device)).identity).not.toBeNull();
    pass(2 * MINUTE);
    expect((await session(device)).identity).toBeNull();
  });

  it('are kept alive by work', async () => {
    const device = browser();
    await signIn(device, DESK);
    pass(ACCESS_LIMITS.sessionIdleMs - MINUTE);
    expect((await device.send('/api/identity/clinic')).status).toBe(200);
    pass(2 * MINUTE);
    expect((await session(device)).identity).not.toBeNull();
  });

  it('end at sign-out, even if the cookie is kept', async () => {
    const device = browser();
    await signIn(device, DESK);
    const kept = device.cookies.get('clinickel_session') ?? '';
    await device.call('/api/auth/end', { forget: false });
    device.cookies.set('clinickel_session', kept);
    expect((await session(device)).identity).toBeNull();
  });

  it('cannot be made up', async () => {
    const device = browser();
    device.cookies.set('clinickel_session', `${DEMO_CLINIC_ID}.guessed`);
    expect((await device.send('/api/identity/clinic')).status).toBe(401);
    device.cookies.set('clinickel_session', 'nonsense');
    expect((await device.send('/api/identity/clinic')).status).toBe(401);
  });
});

describe('the owner’s second factor', () => {
  beforeEach(forgetAuthenticators);

  it('is needed before anything only an owner may do', async () => {
    const device = browser();
    expect((await signIn(device, OWNER)).secondFactor).toBe('set_up');
    expect((await device.send('/api/identity/staff')).status).toBe(403);
    // The doctor's side of the same person needs no more than the code by text.
    expect((await device.send('/api/identity/clinic')).status).toBe(200);
    await unlockOwner(device);
    expect((await device.send('/api/identity/staff')).status).toBe(200);
    expect((await session(device)).identity?.secondFactor).toBe('done');
    pass(ACCESS_LIMITS.secondFactorLastsMs - MINUTE);
    // Work, so that the session does not end for being idle.
    expect((await device.send('/api/identity/clinic')).status).toBe(200);
    pass(2 * MINUTE);
    expect((await session(device)).identity?.secondFactor).toBe('enter');
  });

  it('is asked again after a PIN, and takes each code once', async () => {
    const device = browser();
    const owner = await signIn(device, OWNER);
    await device.call('/api/auth/set-pin', { pin: '2580' });
    const secret = await unlockOwner(device);
    await pinIn(device, owner, '2580');
    expect((await session(device)).identity?.secondFactor).toBe('enter');
    const used = totpCode(secret, totpStep(new Date(clock)));
    expect(await device.call('/api/auth/second-factor/enter', { code: used })).toEqual({
      status: 'wrong_code',
    });
    pass(MINUTE);
    const fresh = totpCode(secret, totpStep(new Date(clock)));
    expect(await device.call('/api/auth/second-factor/enter', { code: fresh })).toMatchObject({
      status: 'done',
    });
  });

  it('cannot be added from a PIN session, or replaced once confirmed', async () => {
    const device = browser();
    const owner = await signIn(device, OWNER);
    await device.call('/api/auth/set-pin', { pin: '2580' });
    await pinIn(device, owner, '2580');
    expect((await session(device)).identity?.secondFactor).toBe('sign_in_again');
    expect((await device.send('/api/auth/second-factor/set-up', {})).status).toBe(403);
    await signIn(device, OWNER);
    await unlockOwner(device);
    await signIn(device, OWNER);
    expect((await device.send('/api/auth/second-factor/set-up', {})).status).toBe(403);
  });

  it('waits after wrong codes', async () => {
    const device = browser();
    await signIn(device, OWNER);
    const secret = await unlockOwner(device);
    await signIn(device, OWNER);
    const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
    const right = () => totpCode(secret, totpStep(new Date(clock)));
    for (let guess = 1; guess <= ACCESS_LIMITS.secondFactorGuesses; guess++) {
      await device.call('/api/auth/second-factor/enter', { code: wrong(right()) });
    }
    pass(MINUTE);
    expect(await device.call('/api/auth/second-factor/enter', { code: right() })).toEqual({
      status: 'locked',
    });
    pass(ACCESS_LIMITS.secondFactorLockMs);
    expect(await device.call('/api/auth/second-factor/enter', { code: right() })).toMatchObject({
      status: 'done',
    });
  });
});

describe('signing a device out remotely', () => {
  beforeEach(forgetAuthenticators);

  const write = (device: Browser, path: string, body: unknown) =>
    device.send(path, body, { 'idempotency-key': newId() });

  it('ends its session and its PINs', async () => {
    const lost = browser();
    const desk = await signIn(lost, DESK);
    await lost.call('/api/auth/set-pin', { pin: '2580' });
    const office = browser();
    await signIn(office, OWNER);
    await unlockOwner(office);

    const devices = await office.call<{ id: string }[]>('/api/identity/devices');
    const [row] = await test.asOwner<{ device_id: string }>(
      'select device_id from sessions where membership_id = $1 and ended_at is null order by started_at desc limit 1',
      [desk.staffId],
    );
    expect(devices.map((device) => device.id)).toContain(row?.device_id);
    const response = await write(office, '/api/identity/revoke-device', {
      deviceId: row?.device_id,
    });
    expect(response.status).toBe(200);

    expect((await session(lost)).identity).toBeNull();
    expect(await pinIn(lost, desk, '2580')).toEqual({ status: 'unavailable' });
    // Proving the number again registers it again.
    await signIn(lost, DESK);
    expect((await session(lost)).identity?.staffId).toBe(desk.staffId);
  });

  it('is for the owner, and needs a request key', async () => {
    const desk = browser();
    await signIn(desk, DESK);
    expect((await desk.send('/api/identity/devices')).status).toBe(403);
    const deviceId = newId();
    expect((await write(desk, '/api/identity/revoke-device', { deviceId })).status).toBe(403);
    expect((await desk.send('/api/identity/revoke-device', { deviceId })).status).toBe(400);
  });

  it('also happens to someone deactivated, who stays out if reactivated', async () => {
    const theirs = browser();
    const doctor = await signIn(theirs, DOCTOR);
    await theirs.call('/api/auth/set-pin', { pin: '1357' });
    const office = browser();
    await signIn(office, OWNER);
    await unlockOwner(office);
    const change = (active: boolean) =>
      write(office, '/api/identity/update-staff', {
        staffId: doctor.staffId,
        fullName: doctor.fullName,
        phone: DOCTOR,
        registrationNumber: 'DEMO-MMC-0002',
        roles: ['doctor'],
        branches: 'all',
        active,
      });
    expect((await change(false)).status).toBe(200);
    expect((await session(theirs)).identity).toBeNull();
    expect((await change(true)).status).toBe(200);
    expect((await session(theirs)).identity).toBeNull();
    expect(await pinIn(theirs, doctor, '1357')).toEqual({ status: 'unavailable' });
  });

  it('leaves a whole audit trail with no codes or PINs in it', async () => {
    pass(DAY);
    const device = browser();
    await signIn(device, DESK);
    await device.call('/api/auth/set-pin', { pin: '2580' });
    const rows = await test.asOwner<{ action: string; text: string }>(
      // Only what was recorded: hashes, IDs and times can hold any four digits by chance.
      `select action, concat(before_data, after_data) as text from audit_log`,
    );
    const actions = new Set(rows.map((row) => row.action));
    for (const action of ['session.start', 'session.end', 'pin.set', 'device.register']) {
      expect(actions, action).toContain(action);
    }
    // A device's ID is random, and can hold the PIN's digits by chance.
    const withoutIds = (text: string) =>
      text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '');
    expect(rows.filter((row) => withoutIds(row.text).includes('2580'))).toEqual([]);
    expect(await test.database.withTenant(DEMO_CLINIC_ID, findBrokenAuditEntries)).toEqual([]);
  });
});
