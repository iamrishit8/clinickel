import { insertMembership } from '../identity.ts';
import {
  branches,
  clinics,
  doctorProfiles,
  doctorSchedules,
  letterheads,
  openingPeriods,
  patients,
  services,
  taxRegistrations,
} from '../schema/index.ts';
import type { Database } from '../database.ts';
import { DEMO_GSTIN, DEMO_HOUSEHOLDS, DEMO_SERVICES, DEMO_STAFF, demoPhone } from './demo-data.ts';
import { runSeeds, type Seed } from './framework.ts';

export const DEMO_CLINIC_ID = '019b76da-a800-7000-8000-00000000d300';

const clinic: Seed = {
  name: 'demo-clinic',
  async run(tx, { clinicId, id }) {
    await tx.insert(clinics).values({ id: clinicId, name: 'Sahyadri Family Clinic (Demo)' });
    await tx.insert(branches).values({
      id: id('branch:1'),
      clinicId,
      name: 'Kothrud',
      address: '12 Example Lane, Kothrud',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411038',
      phone: demoPhone(0),
    });
  },
};

const staff: Seed = {
  name: 'demo-staff',
  async run(tx, { clinicId, id }) {
    for (const [index, [fullName, role, registrationNumber]] of DEMO_STAFF.entries()) {
      await insertMembership(tx, {
        id: id(`staff:${index}`),
        clinicId,
        fullName,
        // The owner of a small clinic usually sees patients too.
        roles: role === 'owner' ? ['owner', 'doctor'] : [role],
        phone: demoPhone(100 + index),
        registrationNumber: registrationNumber ?? null,
      });
    }
  },
};

const demoPatients: Seed = {
  name: 'demo-patients',
  async run(tx, { clinicId, id }) {
    await tx.insert(patients).values(
      DEMO_HOUSEHOLDS.flatMap(({ language, members }, household) =>
        members.map(([fullName, sex, dateOfBirth], member) => ({
          id: id(`patient:${household}:${member}`),
          clinicId,
          fullName,
          sex,
          dateOfBirth,
          phone: demoPhone(1000 + household),
          preferredLanguage: language,
        })),
      ),
    );
  },
};

/** Morning and evening, Monday to Saturday, as many clinics keep. */
const demoSetup: Seed = {
  name: 'demo-setup',
  async run(tx, { clinicId, id }) {
    await tx.insert(openingPeriods).values(
      [1, 2, 3, 4, 5, 6].flatMap((day) =>
        [
          ['09:30', '13:00'],
          ['17:00', '20:30'],
        ].map(([opens = '', closes = '']) => ({
          clinicId,
          branchId: id('branch:1'),
          day,
          opens,
          closes,
        })),
      ),
    );
    const doctors = DEMO_STAFF.flatMap(([, role], index) =>
      role === 'owner' || role === 'doctor' ? [index] : [],
    );
    await tx.insert(doctorProfiles).values(
      doctors.map((index) => ({
        clinicId,
        membershipId: id(`staff:${index}`),
        qualifications: 'MBBS',
        consultationFeePaise: 50_000,
        followUpFeePaise: 30_000,
        followUpDays: 7,
      })),
    );
    await tx.insert(letterheads).values({ clinicId, tagline: 'Family medicine for all ages' });
  },
};

/** Each demo doctor's week, within the branch's opening hours. */
const demoSchedules: Seed = {
  name: 'demo-schedules',
  async run(tx, { clinicId, id }) {
    const sessions = [1, 2, 3, 4, 5, 6].flatMap((day) =>
      [
        ['10:00', '13:00'],
        ['17:30', '20:00'],
      ].map(([starts = '', ends = '']) => ({
        day,
        starts,
        ends,
        slotMinutes: 10,
        walkInQuota: 6,
        onlineQuota: 5,
      })),
    );
    await tx
      .insert(doctorSchedules)
      .values(
        DEMO_STAFF.flatMap(([, role], index) =>
          role === 'owner' || role === 'doctor'
            ? [{ clinicId, membershipId: id(`staff:${index}`), branchId: id('branch:1'), sessions }]
            : [],
        ),
      );
  },
};

/**
 * A price list with exempt and taxed items, and an invented GSTIN for the branch, so that a bill
 * shows both kinds of line.
 */
const demoPrices: Seed = {
  name: 'demo-prices',
  async run(tx, { clinicId, id }) {
    await tx.insert(services).values(
      DEMO_SERVICES.map(([name, kind, rupees, gstRate, taxCode], index) => ({
        id: id(`service:${index}`),
        clinicId,
        name,
        kind,
        pricePaise: rupees * 100,
        gstRate,
        taxCode,
      })),
    );
    await tx
      .insert(taxRegistrations)
      .values({ clinicId, branchId: id('branch:1'), gstin: DEMO_GSTIN });
  },
};

/** Later phases append their own seeds here. */
export const DEMO_SEEDS: readonly Seed[] = [
  clinic,
  staff,
  demoPatients,
  demoSetup,
  demoSchedules,
  demoPrices,
];

export function seedDemoClinic(database: Database): Promise<string[]> {
  return runSeeds(database, DEMO_CLINIC_ID, DEMO_SEEDS);
}
