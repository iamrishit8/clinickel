/**
 * For tests: a hub and a cloud, each with its own database, speaking over the cloud's real routes,
 * and what a front desk does on either.
 */
import { createSmsSimulator } from '@clinickel/adapters';
import { newId, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic, SYNCED_TABLE_NAMES } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { createApp } from '../app.ts';
import { createAuth } from '../auth/service.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { registerPatient, updatePatient } from '../patients/commands.ts';
import { execute } from '../pipeline/command.ts';
import { httpCloudLink } from './client.ts';
import { addHub } from './hubs.ts';
import { newHubKey } from './key.ts';

export const clinicId = DEMO_CLINIC_ID;
export const owner: Actor = {
  kind: 'staff',
  clinicId,
  staffId: newId(),
  roles: ['owner', 'doctor'],
};

export type Cloud = ReturnType<typeof createApp>;

/** The cloud's routes over this database. */
export function cloudApp(database: TestDatabase): Cloud {
  const logger = createLogger('error', () => {});
  const auth = createAuth({ database: database.database, sms: createSmsSimulator(), logger });
  const config = loadConfig({
    CLINICKEL_MODE: 'cloud',
    CLINICKEL_DATABASE_URL: 'postgres://unused/unused',
  });
  return createApp({ config, logger, api: { database: database.database, auth } });
}

export const connectTo = (app: Cloud, key: string) =>
  httpCloudLink({
    url: 'https://cloud.example',
    key,
    send: (url, init) => app.request(url, init),
  });

/** The cloud holds the demo clinic and has let in one hub, which holds nothing yet. */
export async function startPair() {
  const cloud = await createTestDatabase();
  const hub = await createTestDatabase();
  await seedDemoClinic(cloud.database);
  const app = cloudApp(cloud);
  const made = newHubKey(clinicId);
  const { hubId } = await execute(cloud.database, addHub, {
    actor: owner,
    input: { name: 'Reception', keyHash: made.keyHash },
  });
  return { cloud, hub, app, link: connectTo(app, made.key), key: made.key, hubId };
}

export const newPatient = (fullName: string, phone: string) => ({
  fullName,
  phone,
  sex: 'female',
  dateOfBirth: '1984-03-12',
  dateOfBirthEstimated: false,
  preferredLanguage: 'en',
  notDuplicates: [],
});

/** A test database, or anything else that can be written to and looked into the same way. */
export type Server = Pick<TestDatabase, 'database' | 'asOwner'>;

export async function register(at: Server, fullName: string, phone: string) {
  const input = newPatient(fullName, phone);
  return (await execute(at.database, registerPatient, { actor: owner, input })).patientId;
}

/** Changes some details, from a form opened on what is there now. */
export async function edit(at: Server, patientId: string, changes: Record<string, string>) {
  const [seen] = await at.asOwner<Record<string, unknown>>(
    `select full_name as "fullName", phone, sex, date_of_birth::text as "dateOfBirth",
       date_of_birth_estimated as "dateOfBirthEstimated",
       preferred_language as "preferredLanguage"
     from patients where id = $1`,
    [patientId],
  );
  await execute(at.database, updatePatient, {
    actor: owner,
    input: { patientId, ...seen, ...changes, seen },
  });
}

export const nameOf = async (at: Server, patientId: string) =>
  (
    await at.asOwner<{ full_name: string }>('select full_name from patients where id = $1', [
      patientId,
    ])
  )[0]?.full_name;

/** Every synced record, with a membership's number in place of its server's own user ID. */
export async function contents(at: Server) {
  const all: Record<string, unknown[]> = {};
  for (const table of SYNCED_TABLE_NAMES) {
    const data =
      table === 'memberships'
        ? `(to_jsonb(t) - 'user_id') || jsonb_build_object('phone', u.phone)`
        : 'to_jsonb(t)';
    const join = table === 'memberships' ? 'join users u on u.id = t.user_id' : '';
    const found = await at.asOwner<{ data: unknown }>(
      `select ${data} as data from ${table} t ${join} order by 1`,
    );
    all[table] = found.map((row) => row.data);
  }
  return all;
}

/** Every audit entry, without the order it arrived in here. */
export async function logEntries(at: Server) {
  const found = await at.asOwner<{ entry: string }>(
    `select (to_jsonb(a) - 'position' - 'local')::text as entry from audit_log a order by id`,
  );
  return found.map((row) => row.entry);
}
