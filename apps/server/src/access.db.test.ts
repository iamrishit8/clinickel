import type { Certificates, ClinicSetup } from '@clinickel/contracts';
/** Each role, over HTTP, can do exactly what is written here and nothing else. */
import { createSmsSimulator } from '@clinickel/adapters';
import type { Identity } from '@clinickel/contracts';
import {
  ALL_PERMISSIONS,
  isViewAction,
  newId,
  NOTICE_VERSION,
  STAFF_ROLES,
  type StaffRole,
  emptyNote,
  emptyPrescription,
  todayInIndia,
  weekdayOf,
} from '@clinickel/core';
import { seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { createAuth } from './auth/service.ts';
import { totpCode, totpStep } from './auth/totp.ts';
import { loadConfig } from './config.ts';
import * as auditQueries from './audit/queries.ts';
import * as clinicalCommands from './encounters/commands.ts';
import * as clinicalQueries from './encounters/queries.ts';
import * as consentCommands from './consent/commands.ts';
import * as consentQueries from './consent/queries.ts';
import * as commands from './identity/commands.ts';
import * as queries from './identity/queries.ts';
import { medicineOperations } from './prescribing/medicines.ts';
import { readPrescriptions, savePrescription } from './prescribing/prescriptions.ts';
import { readHabits, removeTemplate, saveTemplate } from './prescribing/templates.ts';
import { referenceFor } from './prescribing/reference.ts';
import * as setup from './identity/setup.ts';
import * as appointments from './appointments/commands.ts';
import * as appointmentQueries from './appointments/queries.ts';
import * as queue from './queue/commands.ts';
import * as delays from './queue/delay.ts';
import * as queueQueries from './queue/queries.ts';
import * as screens from './queue/screens.ts';
import * as schedule from './schedule/commands.ts';
import * as visit from './visit/commands.ts';
import * as visitQueries from './visit/queries.ts';
import * as hubHealth from './sync/health.ts';
import * as hubs from './sync/hubs.ts';
import { createLogger } from './logger.ts';
import { execute } from './pipeline/command.ts';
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
  'GET /api/schedule/holidays': anyStaff,
  'POST /api/schedule/set-doctor-schedule': ownerOnly,
  'POST /api/schedule/add-holiday': ['owner', 'receptionist'],
  'POST /api/schedule/cancel-holiday': ['owner', 'receptionist'],
  'POST /api/appointments/day': desk,
  'POST /api/appointments/patient': desk,
  'GET /api/appointments/to-move': desk,
  'POST /api/appointments/book': desk,
  'POST /api/appointments/move': desk,
  'POST /api/appointments/cancel': desk,
  'POST /api/appointments/mark': desk,
  'POST /api/queue/day': desk,
  'POST /api/queue/check-in': desk,
  'POST /api/queue/move': desk,
  'POST /api/queue/priority': desk,
  'POST /api/queue/delays': desk,
  'POST /api/queue/tell-delay': desk,
  'POST /api/queue/screens': desk,
  'POST /api/queue/add-screen': desk,
  'POST /api/queue/remove-screen': desk,
  'GET /api/site': desk,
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
  'POST /api/patients/viewed': lookUp,
  'POST /api/clinical/summary': ['doctor'],
  'POST /api/clinical/add': ['doctor'],
  'POST /api/clinical/end': ['doctor'],
  'POST /api/clinical/notes': ['doctor'],
  'POST /api/clinical/save-note': ['doctor'],
  'POST /api/clinical/ink': ['doctor'],
  'POST /api/clinical/save-ink': ['doctor'],
  'POST /api/paper/list': ['doctor'],
  'POST /api/paper/page': ['doctor'],
  'POST /api/paper/keep': ['doctor'],
  'POST /api/paper/read': ['doctor'],
  'POST /api/paper/use': ['doctor'],
  'POST /api/paper/set-aside': ['doctor'],
  'POST /api/dictation/state': ['doctor'],
  'POST /api/dictation/transcribe': ['doctor'],
  'POST /api/dictation/medicines': ['doctor'],
  'POST /api/dictation/add-medicines': ['doctor'],
  'POST /api/vitals/read': ['doctor', 'receptionist'],
  'POST /api/vitals/record': ['doctor', 'receptionist'],
  'POST /api/vitals/strike': ['doctor', 'receptionist'],
  'POST /api/prescriptions/read': ['doctor'],
  'POST /api/prescriptions/save': ['doctor'],
  'POST /api/prescriptions/check': ['doctor'],
  'POST /api/prescriptions/sign': ['doctor'],
  'POST /api/prescriptions/habits': ['doctor'],
  'POST /api/prescriptions/templates/save': ['doctor'],
  'POST /api/prescriptions/templates/remove': ['doctor'],
  'POST /api/certificates/read': ['doctor'],
  'POST /api/certificates/issue': ['doctor'],
  'POST /api/certificates/cancel': ['doctor'],
  'GET /api/billing/prices': ['owner', 'doctor', 'receptionist', 'pharmacist', 'accountant'],
  'POST /api/billing/services/save': ownerOnly,
  'POST /api/billing/gstin': ownerOnly,
  'POST /api/billing/day': ['owner', 'receptionist', 'pharmacist', 'accountant'],
  'POST /api/billing/patient': ['owner', 'receptionist', 'pharmacist', 'accountant'],
  'POST /api/billing/issue': ['owner', 'receptionist'],
  'POST /api/billing/upi-id': ownerOnly,
  'POST /api/billing/upi/code': ['owner', 'receptionist'],
  'POST /api/billing/upi/status': ['owner', 'receptionist'],
  'POST /api/billing/pay': ['owner', 'receptionist'],
  'POST /api/billing/payment-check': ['owner', 'receptionist', 'accountant'],
  'POST /api/billing/dues': ['owner', 'receptionist', 'pharmacist', 'accountant'],
  'POST /api/billing/cancel': ownerOnly,
  'POST /api/billing/refund': ['owner', 'receptionist'],
  'POST /api/billing/strike': ['owner', 'accountant'],
  'POST /api/billing/cash': ['owner', 'receptionist', 'accountant'],
  'POST /api/billing/cash/open': ['owner', 'receptionist'],
  'POST /api/billing/cash/count': ['owner', 'receptionist'],
  'POST /api/insurance/patient': ['owner', 'doctor', 'receptionist', 'accountant'],
  'POST /api/insurance/open': ['owner', 'doctor', 'receptionist', 'accountant'],
  'POST /api/insurance/choices': ['doctor'],
  'POST /api/insurance/pack': ['owner', 'doctor', 'receptionist'],
  'POST /api/insurance/policies/save': ['owner', 'receptionist'],
  'POST /api/insurance/prepare': ['owner', 'receptionist'],
  'POST /api/insurance/status': ['owner', 'receptionist', 'accountant'],
  'POST /api/insurance/release': ['doctor'],
  'POST /api/billing/expenses': ['owner', 'accountant'],
  'POST /api/billing/gst': ['owner', 'accountant'],
  'POST /api/billing/books/file': ['owner', 'accountant'],
  'POST /api/billing/expenses/record': ['owner', 'receptionist', 'accountant'],
  'POST /api/billing/expenses/pay': ['owner', 'accountant'],
  'POST /api/billing/expenses/strike': ['owner', 'accountant'],
  'POST /api/billing/vendors/save': ['owner', 'accountant'],
  'POST /api/billing/discount-limit': ownerOnly,
  'POST /api/billing/discounts/ask': ['owner', 'receptionist'],
  'POST /api/billing/discounts/decide': ownerOnly,
  'POST /api/billing/discounts/issue': ['owner', 'receptionist'],
  'GET /api/billing/discounts': ['owner', 'receptionist'],
  'GET /api/billing/discounts/waiting': ['owner', 'receptionist'],
  'POST /api/medicines/search': ['owner', 'doctor', 'pharmacist'],
  'POST /api/medicines/own': ['owner', 'doctor', 'pharmacist'],
  'POST /api/medicines/add': ['doctor', 'pharmacist'],
  'POST /api/medicines/remove': ['doctor', 'pharmacist'],
  'POST /api/consent/overview': lookUp,
  'POST /api/consent/record': desk,
  'POST /api/consent/withdraw': desk,
  'GET /api/audit/entries': ownerOnly,
  'GET /api/audit/check': ownerOnly,
  'GET /api/hubs/health': ownerOnly,
  'GET /api/hubs/list': ownerOnly,
  'POST /api/hubs/add': ownerOnly,
  'POST /api/hubs/revoke': ownerOnly,
};

let test: TestDatabase;
let app: ReturnType<typeof createApp>;
const sms = createSmsSimulator();
let clock = new Date('2026-06-01T09:00:00Z').getTime();

interface Person {
  identity: Identity;
  send(route: string, body?: unknown, extra?: Record<string, string>): Promise<Response>;
}

/** Signs a number in with a browser of its own, which keeps its cookies. */
async function signIn(phone: string): Promise<Person> {
  const cookies = new Map<string, string>();
  async function send(route: string, body?: unknown, extra?: Record<string, string>) {
    const [method = '', path = ''] = route.split(' ');
    const response = await app.request(path, {
      method,
      headers: {
        'content-type': 'application/json',
        'idempotency-key': newId(),
        cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        ...extra,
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

describe('a sheet of handwriting', () => {
  it('may be far larger than any other write, up to its own limit', async () => {
    const save = (count: number) =>
      as('doctor').send('POST /api/clinical/save-ink', {
        patientId: newId(),
        date: todayInIndia(new Date()),
        added: Array.from({ length: count }, () => ({
          id: newId(),
          points: Array.from({ length: 1500 }, () => 9),
        })),
        erased: [],
      });
    // About 100 kB: read, and then refused only for naming no patient.
    expect((await save(30)).status).toBe(404);
    // Past the limit it is never read. Which refusal depends on whether the length was declared.
    expect([400, 413]).toContain((await save(300)).status);
  });
});

describe('what was read or dictated', () => {
  it('fits though long and in Hindi', async () => {
    // Six thousand characters of Devanagari are some 18 kB, past what other writes may be.
    const find = await as('doctor').send('POST /api/dictation/medicines', {
      patientId: newId(),
      text: 'द'.repeat(6000),
    });
    expect(find.status).toBe(404);
  });
});

describe('routes', () => {
  it('are all listed here', () => {
    const served = app.routes
      // Sign-in has no permission to hold yet, and the message inbox is for development.
      .filter(({ method, path }) => method !== 'ALL' && path.startsWith('/api/'))
      .filter(({ path }) => !path.startsWith('/api/auth/') && !path.startsWith('/api/dev/'))
      // A waiting-room screen proves itself with its own secret: `queue/screens.db.test.ts`.
      .filter(({ path }) => !path.startsWith('/api/tv/'))
      // The public pages have no session: `visit/visit.db.test.ts` covers them.
      .filter(({ path }) => !path.startsWith('/api/public/'))
      .map(({ method, path }) => `${method} ${path}`);
    expect(served.sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('are behind a permission from the matrix', () => {
    const medicines = medicineOperations(referenceFor(undefined));
    const reads = {
      searchMedicines: medicines.search,
      listMedicines: medicines.list,
      ...queries,
      readSetup: setup.readSetup,
      readHolidays: schedule.readHolidays,
      readDay: appointmentQueries.readDay,
      readToMove: appointmentQueries.readToMove,
      readQueue: queueQueries.readQueue,
      readDelays: delays.readDelays,
      readScreens: screens.readScreens,
      readPatientAppointments: appointmentQueries.readPatientAppointments,
      findPatients: patientQueries.findPatients,
      findExisting: patientQueries.findExisting,
      readPatient: patientQueries.readPatient,
      readAudit: auditQueries.readAudit,
      readConsent: consentQueries.readConsent,
      ...clinicalQueries,
      readPrescriptions,
      readHabits,
      readHubs: hubs.readHubs,
      ...visitQueries,
      readHealth: hubHealth.readHealth(undefined),
    };
    const writes = {
      ...commands,
      setOpeningHours: setup.setOpeningHours,
      setDoctorProfile: setup.setDoctorProfile,
      setLetterhead: setup.setLetterhead,
      setDoctorSchedule: schedule.setDoctorSchedule,
      addHoliday: schedule.addHoliday,
      cancelHoliday: schedule.cancelHoliday,
      ...appointments,
      checkIn: queue.checkIn,
      moveToken: queue.moveToken,
      prioritise: queue.prioritise,
      tellDelay: delays.tellDelay,
      addScreen: screens.addScreen,
      removeScreen: screens.removeScreen,
      ...consentCommands,
      ...clinicalCommands,
      savePrescription,
      saveTemplate,
      removeTemplate,
      addMedicine: medicines.add,
      removeMedicine: medicines.remove,
      ...visit,
      addHub: hubs.addHub,
      revokeHub: hubs.revokeHub,
      registerPatient: patientCommands.registerPatient,
      updatePatient: patientCommands.updatePatient,
      recordOfflineViews: patientCommands.recordOfflineViews,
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
    const { recordOfflineViews, ...changing } = writes;
    // Written to the log, but what it records is looking.
    expect(isViewAction(recordOfflineViews.permission.action)).toBe(true);
    for (const { permission } of Object.values(changing)) {
      expect(isViewAction(permission.action), permission.action).toBe(false);
    }
  });

  it('refuse a waiting entry that someone else made', async () => {
    const madeBy = { 'x-clinickel-staff': as('doctor').identity.staffId };
    const route = 'POST /api/patients/register';
    expect((await as('receptionist').send(route, {}, madeBy)).status).toBe(401);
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

describe('another clinic', () => {
  const phone = '5550000300';
  /** IDs of the demo clinic, known to the outsider as if leaked. */
  const theirs = {
    patientId: '',
    otherPatientId: '',
    branchId: '',
    staffId: '',
    deviceId: '',
    hubId: '',
    holidayId: '',
    appointmentId: '',
    entryId: '',
    screenId: '',
    medicineId: '',
    templateId: '',
    certificateId: '',
    serviceId: '',
    vendorId: '',
    expenseId: '',
    policyId: '',
    claimId: '',
  };
  const booked = { date: '', time: '' };
  const secrets: string[] = [];
  let outsider: Person;

  const body = async <T>(person: Person, route: string, input?: unknown) => {
    const response = await person.send(route, input);
    expect(response.status, route).toBe(200);
    return (await response.json()) as T;
  };

  beforeAll(async () => {
    const owner = as('owner');
    const patient = {
      fullName: 'Zubin Contractor',
      phone: '+915550002400',
      sex: 'male',
      dateOfBirth: '1980-01-01',
      dateOfBirthEstimated: false,
      preferredLanguage: 'en',
    };
    const register = async (fullName: string) =>
      (
        await body<{ result: { patientId: string } }>(owner, 'POST /api/patients/register', {
          ...patient,
          fullName,
        })
      ).result.patientId;
    theirs.patientId = await register(patient.fullName);
    theirs.otherPatientId = await register('Perizad Contractor');
    const clinic = await body<{ name: string; branches: { id: string }[] }>(
      owner,
      'GET /api/identity/clinic',
    );
    theirs.branchId = clinic.branches[0]?.id ?? '';
    const doctor = (await body<ClinicSetup>(owner, 'GET /api/identity/setup')).schedules.find(
      (one) => one.branchId === theirs.branchId,
    )?.staffId;
    theirs.entryId = (
      await body<{ result: { entryId: string } }>(owner, 'POST /api/queue/check-in', {
        patientId: theirs.patientId,
        branchId: theirs.branchId,
        staffId: doctor,
        date: todayInIndia(new Date()),
      })
    ).result.entryId;
    theirs.screenId = (
      await body<{ result: { screenId: string } }>(owner, 'POST /api/queue/add-screen', {
        branchId: theirs.branchId,
        languages: 'hi-en',
        showNames: true,
        secretHash: 'b'.repeat(64),
      })
    ).result.screenId;
    theirs.hubId = (
      await body<{ result: { hubId: string } }>(owner, 'POST /api/hubs/add', {
        name: 'Front desk computer',
        keyHash: 'a'.repeat(64),
      })
    ).result.hubId;
    theirs.staffId = as('doctor').identity.staffId;
    theirs.holidayId = (
      await body<{ result: { id: string } }>(owner, 'POST /api/schedule/add-holiday', {
        staffId: null,
        branchId: null,
        from: '2099-01-01',
        to: '2099-01-01',
        reason: 'Zubin family function',
      })
    ).result.id;
    theirs.deviceId = as('doctor').identity.deviceId;
    const setup = await body<ClinicSetup>(owner, 'GET /api/identity/setup');
    const week = setup.schedules.find((one) => one.branchId === theirs.branchId);
    // The first day from tomorrow that this doctor sits.
    for (let days = 1; !booked.date && days < 9; days += 1) {
      const date = todayInIndia(new Date(Date.now() + days * 86_400_000));
      const session = week?.sessions.find((one) => one.day === weekdayOf(date));
      if (session) Object.assign(booked, { date, time: session.starts });
    }
    theirs.appointmentId = (
      await body<{ result: { appointmentId: string } }>(owner, 'POST /api/appointments/book', {
        patientId: theirs.patientId,
        branchId: theirs.branchId,
        staffId: week?.staffId,
        ...booked,
        channel: 'phone',
      })
    ).result.appointmentId;
    theirs.medicineId = (
      await body<{ result: { id: string } }>(as('doctor'), 'POST /api/medicines/add', {
        brand: 'Zubinol',
        salts: [{ name: 'Zubinamide', strength: '5 mg' }],
        form: 'tablet',
      })
    ).result.id;
    theirs.templateId = (
      await body<{ result: { id: string } }>(
        as('doctor'),
        'POST /api/prescriptions/templates/save',
        {
          name: 'Zubin fever',
          prescription: { items: [], advice: 'Zubin rest' },
        },
      )
    ).result.id;
    await body(as('doctor'), 'POST /api/certificates/issue', {
      patientId: theirs.patientId,
      content: {
        kind: 'referral',
        to: 'Zubin Heart Centre',
        urgent: false,
        reason: 'Zubin palpitations',
        history: '',
        remarks: '',
      },
    });
    theirs.certificateId =
      (
        await body<Certificates>(as('doctor'), 'POST /api/certificates/read', {
          patientId: theirs.patientId,
        })
      ).certificates[0]?.id ?? '';
    theirs.serviceId = (
      await body<{ result: { serviceId: string } }>(owner, 'POST /api/billing/services/save', {
        name: 'Zubin dressing',
        kind: 'procedure',
        pricePaise: 12_300,
        gstRate: null,
        taxCode: null,
        active: true,
      })
    ).result.serviceId;
    theirs.vendorId = (
      await body<{ result: { vendorId: string } }>(owner, 'POST /api/billing/vendors/save', {
        name: 'Zubin traders',
        phone: null,
        gstin: null,
        active: true,
      })
    ).result.vendorId;
    theirs.expenseId = (
      await body<{ result: { expenseId: string } }>(owner, 'POST /api/billing/expenses/record', {
        branchId: theirs.branchId,
        vendorId: theirs.vendorId,
        category: 'supplies',
        description: 'Zubin gloves',
        amountPaise: 45_600,
        gstPaise: 0,
      })
    ).result.expenseId;
    const { result: issued } = await body<{ result: { billId: string } }>(
      owner,
      'POST /api/billing/issue',
      {
        patientId: theirs.patientId,
        branchId: theirs.branchId,
        lines: [{ kind: 'service', serviceId: theirs.serviceId, quantity: 1, pricePaise: 12_300 }],
      },
    );
    theirs.policyId = (
      await body<{ result: { policyId: string } }>(owner, 'POST /api/insurance/policies/save', {
        patientId: theirs.patientId,
        insurer: 'Zubin Assurance',
        tpa: null,
        policyNumber: 'ZUBIN-77',
        memberId: null,
        holderName: 'Zubin Contractor',
        relation: 'self',
        employer: null,
        validFrom: null,
        validTo: null,
        active: true,
      })
    ).result.policyId;
    theirs.claimId = (
      await body<{ result: { claimId: string } }>(owner, 'POST /api/insurance/prepare', {
        patientId: theirs.patientId,
        policyId: theirs.policyId,
        billIds: [issued.billId],
      })
    ).result.claimId;
    secrets.push(
      'Zubin dressing',
      'Zubin Assurance',
      'ZUBIN-77',
      'Zubin Heart Centre',
      'Zubin palpitations',
      'Zubin fever',
      'Zubin rest',
      'Zubinamide',
      clinic.name,
      patient.fullName,
      'Front desk computer',
      'Perizad',
      'Zubin family function',
      '5550002400',
      ...Object.values(theirs),
    );

    await execute(test.database, commands.createClinic, {
      actor: { kind: 'system', clinicId: newId() },
      input: {
        name: 'Outside Clinic',
        branch: {
          name: 'Main',
          address: '1 Road',
          city: 'Nashik',
          state: 'Maharashtra',
          pinCode: '422001',
          phone: '02535550100',
        },
        owner: { fullName: 'Outside Owner', phone, isDoctor: true, registrationNumber: 'TEST-2' },
      },
    });
    outsider = await signIn(phone);
    await unlock(outsider);
  });

  it('is shown nothing of this one by any read', async () => {
    const { patientId } = theirs;
    const person = {
      fullName: 'Zubin Contractor',
      phone: '+915550002400',
      sex: 'male',
      dateOfBirth: '1980-01-01',
      dateOfBirthEstimated: false,
      preferredLanguage: 'en',
    };
    const reads: [route: string, input?: unknown][] = [
      ['GET /api/identity/clinic'],
      ['GET /api/identity/staff'],
      ['GET /api/identity/devices'],
      ['GET /api/identity/setup'],
      ['GET /api/schedule/holidays'],
      ['POST /api/appointments/day', { branchId: theirs.branchId, date: booked.date }],
      ['POST /api/appointments/patient', { patientId }],
      ['GET /api/appointments/to-move'],
      ['POST /api/queue/day', { branchId: theirs.branchId }],
      ['POST /api/queue/delays', { branchId: theirs.branchId }],
      ['POST /api/queue/screens', { branchId: theirs.branchId }],
      ['POST /api/patients/search', { search: 'Contractor' }],
      ['POST /api/patients/search', { search: '5550002400' }],
      ['POST /api/patients/existing', person],
      ['POST /api/patients/profile', { patientId }],
      ['POST /api/clinical/summary', { patientId }],
      ['POST /api/clinical/notes', { patientId }],
      ['POST /api/clinical/ink', { patientId }],
      ['POST /api/dictation/state', {}],
      ['POST /api/paper/list', { patientId }],
      ['POST /api/paper/page', { id: patientId }],
      ['POST /api/vitals/read', { patientId }],
      ['POST /api/prescriptions/read', { patientId }],
      ['POST /api/prescriptions/check', { patientId, items: [] }],
      ['POST /api/prescriptions/habits', {}],
      ['POST /api/certificates/read', { patientId }],
      ['GET /api/billing/prices'],
      ['GET /api/billing/discounts'],
      ['GET /api/billing/discounts/waiting'],
      ['POST /api/billing/day', {}],
      ['POST /api/billing/dues', {}],
      ['POST /api/billing/cash', {}],
      ['POST /api/billing/expenses', {}],
      ['POST /api/billing/gst', { from: '2020-01-01', to: '2020-12-31' }],
      ['POST /api/billing/books/file', { from: '2020-01-01', to: '2020-12-31', file: 'rates' }],
      ['POST /api/billing/patient', { patientId }],
      ['POST /api/insurance/patient', { patientId }],
      ['POST /api/insurance/open', {}],
      ['POST /api/insurance/choices', { claimId: theirs.claimId }],
      ['POST /api/insurance/pack', { claimId: theirs.claimId }],
      ['POST /api/medicines/search', { text: 'zubinol' }],
      ['POST /api/medicines/own', {}],
      ['POST /api/consent/overview', { patientId }],
      [`GET /api/audit/entries?entityId=${patientId}`],
      ['GET /api/audit/entries'],
      ['GET /api/audit/check'],
      ['GET /api/hubs/health'],
      ['GET /api/hubs/list'],
      ['GET /api/site'],
    ];
    const listed = Object.keys(ROUTES).filter(
      (route) =>
        !/set-|add-|clinical\/add|clinical\/end|medicines\/add|medicines\/remove|save-note|save-ink|paper\/(keep|read|use)|vitals\/(record|strike)|prescriptions\/(save|sign)|templates\/|certificates\/issue|expenses\/(pay|strike)|vendors\/save|billing\/(services|gstin|issue|upi|pay|cash\/|refund|strike|discount-limit|discounts\/(ask|decide|issue))|insurance\/(policies|prepare|status|release)|remove-|hubs\/add|update|rename|revoke|reset|register|merge|record|withdraw|viewed|cancel|check-in|priority|tell-|\/book|\/move|\/mark|transcribe|dictation\/medicines/.test(
          route,
        ),
    );
    expect(listed.filter((route) => !reads.some(([read]) => read === route))).toEqual([]);

    for (const [route, input] of reads) {
      const response = await outsider.send(route, input);
      // A record of another clinic is simply not there.
      const missing =
        /profile|overview|summary|notes|clinical\/ink|paper\/|vitals\/read|certificates\/read|billing\/patient|insurance\/(patient|choices|pack)|prescriptions\/(read|check)|appointments\/patient/.test(
          route,
        );
      expect(response.status, route).toBe(missing ? 404 : 200);
      // What was asked about may be echoed in the log of the asking, so look for the rest.
      const text = await response.text();
      for (const secret of secrets.filter((one) => one !== patientId)) {
        expect(text, route).not.toContain(secret);
      }
    }
  });

  it('can change nothing in this one', async () => {
    const { patientId, otherPatientId, branchId, staffId, deviceId, hubId, holidayId } = theirs;
    const { appointmentId, entryId, screenId } = theirs;
    const seen = { appointmentId, seen: booked };
    const person = {
      fullName: 'Changed',
      phone: '+915550002499',
      sex: 'male',
      dateOfBirth: '1980-01-01',
      dateOfBirthEstimated: false,
      preferredLanguage: 'en',
    };
    const branch = {
      name: 'Changed',
      address: 'Changed',
      city: 'Changed',
      state: 'Changed',
      pinCode: '422001',
      phone: '02535550100',
    };
    const decision = {
      patientId,
      purpose: 'care',
      language: 'en',
      method: 'verbal',
      guardian: null,
    };
    const writes: [route: string, input: unknown][] = [
      [
        'POST /api/insurance/policies/save',
        {
          patientId,
          policyId: theirs.policyId,
          insurer: 'Changed',
          tpa: null,
          policyNumber: 'Changed',
          memberId: null,
          holderName: 'Changed',
          relation: 'self',
          employer: null,
          validFrom: null,
          validTo: null,
          active: true,
        },
      ],
      ['POST /api/insurance/prepare', { patientId, policyId: theirs.policyId, billIds: [newId()] }],
      [
        'POST /api/insurance/status',
        { claimId: theirs.claimId, seen: 'prepared', status: 'submitted' },
      ],
      [
        'POST /api/insurance/release',
        { claimId: theirs.claimId, diagnosis: 'Changed', prescriptionIds: [], certificateIds: [] },
      ],
      ['POST /api/identity/set-opening-hours', { branchId, periods: [] }],
      [
        'POST /api/identity/set-doctor-profile',
        {
          staffId,
          qualifications: null,
          consultationFeePaise: 0,
          followUpFeePaise: 0,
          followUpDays: 0,
        },
      ],
      ['POST /api/identity/update-branch', { ...branch, branchId, active: true }],
      [
        'POST /api/identity/update-staff',
        { ...membership('doctor', ['doctor']), staffId, branches: 'all', active: false },
      ],
      ['POST /api/identity/revoke-device', { deviceId }],
      [
        'POST /api/billing/services/save',
        {
          serviceId: theirs.serviceId,
          name: 'Changed',
          kind: 'other',
          pricePaise: 1,
          gstRate: null,
          taxCode: null,
          active: false,
        },
      ],
      ['POST /api/billing/gstin', { branchId, gstin: null }],
      ['POST /api/billing/upi-id', { branchId, upiId: null }],
      [
        'POST /api/billing/pay',
        {
          patientId,
          branchId,
          parts: [{ method: 'cash', amountPaise: 100 }],
          fromAdvancePaise: 0,
        },
      ],
      [
        'POST /api/billing/vendors/save',
        { vendorId: theirs.vendorId, name: 'Changed', phone: null, gstin: null, active: false },
      ],
      [
        'POST /api/billing/expenses/pay',
        { branchId, expenseId: theirs.expenseId, method: 'bank', amountPaise: 100 },
      ],
      [
        'POST /api/billing/expenses/strike',
        { kind: 'expense', id: theirs.expenseId, reason: 'Changed' },
      ],
      [
        'POST /api/billing/expenses/record',
        {
          branchId,
          vendorId: theirs.vendorId,
          category: 'other',
          description: 'Changed',
          amountPaise: 100,
          gstPaise: 0,
        },
      ],
      ['POST /api/billing/payment-check', { paymentId: patientId, received: false }],
      ['POST /api/billing/cash/open', { branchId, openingPaise: 100, reason: 'Changed' }],
      [
        'POST /api/billing/cash/count',
        { branchId, countedPaise: 100, expectedPaise: 0, reason: 'Changed' },
      ],
      ['POST /api/billing/discounts/decide', { requestId: patientId, approve: true }],
      ['POST /api/billing/discounts/issue', { requestId: patientId }],
      [
        'POST /api/billing/discounts/ask',
        {
          patientId,
          branchId,
          lines: [
            { kind: 'service', serviceId: theirs.serviceId, quantity: 1, pricePaise: 12_300 },
          ],
          discount: { paise: 100, reason: 'Changed' },
        },
      ],
      ['POST /api/billing/cancel', { billId: patientId, reason: 'Changed' }],
      ['POST /api/billing/strike', { paymentId: patientId, reason: 'Changed' }],
      [
        'POST /api/billing/refund',
        { patientId, branchId, method: 'cash', amountPaise: 100, reason: 'Changed' },
      ],
      [
        'POST /api/billing/issue',
        {
          patientId,
          branchId,
          lines: [
            { kind: 'service', serviceId: theirs.serviceId, quantity: 1, pricePaise: 12_300 },
          ],
        },
      ],
      ['POST /api/schedule/set-doctor-schedule', { staffId, branchId, sessions: [] }],
      [
        'POST /api/schedule/add-holiday',
        { staffId, branchId: null, from: '2099-02-01', to: '2099-02-01', reason: 'Changed' },
      ],
      ['POST /api/schedule/cancel-holiday', { holidayId }],
      [
        'POST /api/appointments/book',
        { patientId, branchId, staffId, ...booked, channel: 'phone' },
      ],
      ['POST /api/appointments/move', { ...seen, branchId, staffId, ...booked }],
      ['POST /api/appointments/cancel', { ...seen, reason: 'clinic' }],
      ['POST /api/appointments/mark', { ...seen, noShow: true }],
      [
        'POST /api/queue/check-in',
        { patientId, branchId, staffId, date: todayInIndia(new Date()) },
      ],
      ['POST /api/queue/move', { entryId, from: 'waiting', to: 'left' }],
      ['POST /api/queue/priority', { entryId, from: 'none', to: 'emergency', reason: 'Fainted' }],
      [
        'POST /api/queue/add-screen',
        { branchId, languages: 'en', showNames: true, secretHash: 'a'.repeat(64) },
      ],
      ['POST /api/queue/remove-screen', { screenId }],
      [
        'POST /api/queue/tell-delay',
        { branchId, staffId, date: todayInIndia(new Date()), session: null, minutes: 30 },
      ],
      ['POST /api/identity/reset-second-factor', { staffId }],
      ['POST /api/patients/update', { patientId, ...person, seen: person }],
      ['POST /api/patients/merge', { keepId: patientId, duplicateId: otherPatientId }],
      ['POST /api/patients/unmerge', { patientId }],
      ['POST /api/patients/viewed', { views: [{ patientId, at: '2026-01-01T00:00:00.000Z' }] }],
      [
        'POST /api/consent/record',
        { ...decision, noticeLanguage: 'en', noticeVersion: NOTICE_VERSION },
      ],
      ['POST /api/consent/withdraw', decision],
      ['POST /api/clinical/add', { patientId, kind: 'allergy', name: 'Penicillin' }],
      ['POST /api/clinical/end', { entryId: patientId, reason: 'mistake' }],
      ['POST /api/vitals/record', { patientId, takenAt: new Date().toISOString(), pulse: 80 }],
      ['POST /api/vitals/strike', { readingId: patientId }],
      [
        'POST /api/clinical/save-ink',
        { patientId, date: todayInIndia(new Date()), added: [], erased: [] },
      ],
      [
        'POST /api/paper/keep',
        {
          patientId,
          date: todayInIndia(new Date()),
          image: '/9j/AAAA',
          width: 1,
          height: 1,
          edges: 'found',
          sharpness: 'sharp',
          glare: 'none',
        },
      ],
      ['POST /api/paper/read', { id: patientId }],
      [
        'POST /api/paper/use',
        {
          id: patientId,
          review: {
            note: { complaints: [], examination: [], diagnosis: [], plan: [] },
            followUp: null,
            medicines: [],
            confirmed: [],
          },
        },
      ],
      ['POST /api/paper/set-aside', { id: patientId }],
      [
        'POST /api/clinical/save-note',
        { patientId, date: todayInIndia(new Date()), seen: emptyNote(), note: emptyNote() },
      ],
      [
        'POST /api/prescriptions/save',
        {
          patientId,
          date: todayInIndia(new Date()),
          seen: emptyPrescription(),
          prescription: emptyPrescription(),
        },
      ],
      [
        'POST /api/prescriptions/sign',
        {
          patientId,
          date: todayInIndia(new Date()),
          prescription: emptyPrescription(),
          checked: [],
        },
      ],
      ['POST /api/hubs/revoke', { hubId }],
      ['POST /api/medicines/remove', { medicineId: theirs.medicineId }],
      ['POST /api/prescriptions/templates/remove', { templateId: theirs.templateId }],
      [
        'POST /api/certificates/issue',
        {
          patientId,
          content: {
            kind: 'fitness',
            purpose: 'Changed',
            fitFrom: todayInIndia(new Date()),
            findings: '',
            remarks: '',
          },
        },
      ],
      ['POST /api/certificates/cancel', { certificateId: theirs.certificateId, reason: 'Changed' }],
    ];
    for (const [route, input] of writes) {
      expect((await outsider.send(route, input)).status, route).toBe(404);
    }
    // The other writes name no record, so they act on the outsider's own clinic alone.
    const own = await body<{ name: string }>(outsider, 'GET /api/identity/clinic');
    expect(own.name).toBe('Outside Clinic');

    const read = await body<{ patient: { fullName: string }; merged: unknown[] }>(
      as('owner'),
      'POST /api/patients/profile',
      { patientId },
    );
    expect(read).toMatchObject({ patient: { fullName: 'Zubin Contractor' }, merged: [] });
    expect((await as('doctor').send('GET /api/identity/clinic')).status).toBe(200);
  });
});
