import { insertMembership } from '../identity.ts';
import { branches, clinics, patients } from '../schema/index.ts';
import type { Database } from '../database.ts';
import { DEMO_HOUSEHOLDS, DEMO_STAFF, demoPhone } from './demo-data.ts';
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

/** Later phases append their own seeds here (schedules, medicines, bills). */
export const DEMO_SEEDS: readonly Seed[] = [clinic, staff, demoPatients];

export function seedDemoClinic(database: Database): Promise<string[]> {
  return runSeeds(database, DEMO_CLINIC_ID, DEMO_SEEDS);
}
