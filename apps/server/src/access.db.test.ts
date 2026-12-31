/** Each role, over HTTP, can do exactly what is written here and nothing else. */
import { createSmsSimulator } from '@clinickel/adapters';
import type { Identity } from '@clinickel/contracts';
import { ALL_PERMISSIONS, isViewAction, newId, STAFF_ROLES, type StaffRole } from '@clinickel/core';
import { seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { createAuth } from './auth/service.ts';
import { totpCode, totpStep } from './auth/totp.ts';
import { loadConfig } from './config.ts';
import * as auditQueries from './audit/queries.ts';
import * as consentCommands from './consent/commands.ts';
import * as consentQueries from './consent/queries.ts';
import * as commands from './identity/commands.ts';
import * as queries from './identity/queries.ts';
import * as setup from './identity/setup.ts';
import { createLogger } from './logger.ts';
import * as patientCommands from './patients/commands.ts';
import * as patientQueries from './patients/queries.ts';

const anyStaff = STAFF_ROLES;
const ownerOnly: readonly StaffRole[] = ['owner'];

const desk: readonly StaffRole[] = ['owner', 'doctor', 'receptionist'];
const lookUp: readonly StaffRole[] = [...desk, 'lab'];

/** Every route behind a permission. A new route fails the first test until it is added. */
const ROUTES: Record<string, readonly StaffRole[]> = {
  'GET /api/identity/clinic': anyStaff,
  'GET /api/identity/staff': ownerOnly,
  'GET /api/identity/devices': ownerOnly,
  'GET /api/identity/setup': anyStaff,
  'POST /api/identity/set-opening-hours': ownerOnly,
  'POST /api/identity/set-doctor-profile': ownerOnly,
  'POST /api/identity/set-letterhead': ownerOnly,
  'POST /api/identity/rename-clinic': ownerOnly,
  'POST /api/identity/add-branch': ownerOnly,
  'POST /api/identity/update-branch': ownerOnly,
  'POST /api/identity/add-staff': ownerOnly,
  'POST /api/identity/update-staff': ownerOnly,
  'POST /api/identity/revoke-device': ownerOnly,
  'POST /api/identity/reset-second-factor': ownerOnly,
  'POST /api/patients/search': lookUp,
  'POST /api/patients/existing': lookUp,
  'POST /api/patients/profile': lookUp,
  'POST /api/patients/register': desk,
  'POST /api/patients/update': desk,
  'POST /api/patients/merge': ['owner', 'doctor'],
  'POST /api/patients/unmerge': ['owner', 'doctor'],
  'POST /api/consent/overview': lookUp,
  'POST /api/consent/record': desk,
  'POST /api/consent/withdraw': desk,
  'GET /api/audit/entries': ownerOnly,
  'GET /api/audit/check': ownerOnly,
};

let test: TestDatabase;
let app: ReturnType<typeof createApp>;
const sms = createSmsSimulator();
let clock = new Date('2026-06-01T09:00:00Z').getTime();

interface Person {
  identity: Identity;
  send(route: string, body?: unknown): Promise<Response>;
}

/** Signs a number in with a browser of its own, which keeps its cookies. */
async function signIn(phone: string): Promise<Person> {
  const cookies = new Map<string, string>();
  async function send(route: string, body?: unknown) {
    const [method = '', path = ''] = route.split(' ');
    const response = await app.request(path, {
      method,
      headers: {
        'content-type': 'application/json',
        'idempotency-key': newId(),
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    for (const header of response.headers.getSetCookie()) {
      const [name = '', value = ''] = (header.split(';')[0] ?? '').split('=');
      cookies.set(name, value);
    }
    return response;
  }
  clock += 60_000;
  await send('POST /api/auth/code', { phone });
  const code = sms.sent().at(-1)?.text.slice(0, 6);
  const response = await send('POST /api/auth/verify', { phone, code });
  const { identity } = (await response.json()) as { identity: Identity };
  return { identity, send };
}

async function unlock(owner: Person) {
  const response = await owner.send('POST /api/auth/second-factor/set-up');
  const { secret } = (await response.json()) as { secret: string };
  const code = totpCode(secret, totpStep(new Date(clock)));
  const entered = await owner.send('POST /api/auth/second-factor/enter', { code });
  expect(await entered.json()).toMatchObject({ status: 'done' });
}

/** One person for each role, holding that role alone. */
const staff = new Map<StaffRole, Person>();
const as = (role: StaffRole) => staff.get(role) as Person;
const phoneOf = (role: StaffRole) => `555000020${STAFF_ROLES.indexOf(role)}`;
const membership = (role: StaffRole, roles: StaffRole[]) => ({
  fullName: `Test ${role}`,
  phone: phoneOf(role),
  roles,
  ...(roles.includes('doctor') ? { registrationNumber: 'TEST-1' } : {}),
});

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const logger = createLogger('error', () => {});
  const auth = createAuth({ database: test.database, sms, logger, now: () => new Date(clock) });
  const config = loadConfig({ CLINICKEL_MODE: 'hub' });
  app = createApp({ config, logger, api: { database: test.database, auth } });

  const demoOwner = await signIn('5550000100');
  await unlock(demoOwner);
  for (const role of STAFF_ROLES) {
    const added = await demoOwner.send('POST /api/identity/add-staff', membership(role, [role]));
    expect(added.status).toBe(200);
    staff.set(role, await signIn(phoneOf(role)));
  }
}, 120_000);
afterAll(() => test.database.close());

const refused = async (person: Person, route: string) => (await person.send(route)).status === 403;

/** The roles the hub does not refuse. An empty body is then turned down as bad input. */
async function rolesLetThrough(route: string) {
  const through: StaffRole[] = [];
  for (const role of STAFF_ROLES) {
    const { status } = await as(role).send(route);
    expect([200, 400, 403, 422]).toContain(status);
    if (status !== 403) through.push(role);
  }
  return through;
}

describe('routes', () => {
  it('are all listed here', () => {
    const served = app.routes
      // Sign-in has no permission to hold yet, and the message inbox is for development.
      .filter(({ method, path }) => method !== 'ALL' && path.startsWith('/api/'))
      .filter(({ path }) => !path.startsWith('/api/auth/') && !path.startsWith('/api/dev/'))
      .map(({ method, path }) => `${method} ${path}`);
    expect(served.sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('are behind a permission from the matrix', () => {
    const reads = {
      ...queries,
      readSetup: setup.readSetup,
      findPatients: patientQueries.findPatients,
      findExisting: patientQueries.findExisting,
      readPatient: patientQueries.readPatient,
      readAudit: auditQueries.readAudit,
      readConsent: consentQueries.readConsent,
    };
    const writes = {
      ...commands,
      setOpeningHours: setup.setOpeningHours,
      setDoctorProfile: setup.setDoctorProfile,
      setLetterhead: setup.setLetterhead,
      ...consentCommands,
      registerPatient: patientCommands.registerPatient,
      updatePatient: patientCommands.updatePatient,
      mergePatients: patientCommands.mergePatients,
      unmergePatient: patientCommands.unmergePatient,
    };
    for (const { permission } of Object.values({ ...writes, ...reads })) {
      expect(ALL_PERMISSIONS).toContain(permission);
    }
    // The log tells looking from changing by the name of the action.
    for (const { permission } of Object.values(reads)) {
      expect(isViewAction(permission.action), permission.action).toBe(true);
    }
    for (const { permission } of Object.values(writes)) {
      expect(isViewAction(permission.action), permission.action).toBe(false);
    }
  });

  it('refuse anyone not signed in', async () => {
    for (const route of Object.keys(ROUTES)) {
      const [method = '', path = ''] = route.split(' ');
      expect((await app.request(path, { method })).status, route).toBe(401);
    }
  });

  it('give a locked owner nothing', async () => {
    expect(as('owner').identity.secondFactor).toBe('set_up');
    for (const route of Object.keys(ROUTES)) {
      expect(await refused(as('owner'), route), route).toBe(true);
    }
  });

  it('let through exactly the roles listed', async () => {
    await unlock(as('owner'));
    for (const [route, roles] of Object.entries(ROUTES)) {
      expect(await rolesLetThrough(route), route).toEqual(roles);
    }
  });
});

describe('a change of roles', () => {
  it('applies to the next request of a session already open', async () => {
    const lab = as('lab');
    const change = (roles: StaffRole[]) =>
      as('owner').send('POST /api/identity/update-staff', {
        ...membership('lab', roles),
        staffId: lab.identity.staffId,
        branches: 'all',
        active: true,
      });
    const unlockNeeded = () => refused(lab, 'GET /api/identity/staff');

    expect((await change(['lab', 'owner'])).status).toBe(200);
    // A new owner gets nothing more until their own authenticator code.
    expect(await unlockNeeded()).toBe(true);
    await unlock(lab);
    expect(await unlockNeeded()).toBe(false);
    expect((await change(['lab'])).status).toBe(200);
    expect(await unlockNeeded()).toBe(true);
  });
});
