import {
  createDemoDrugCatalogue,
  createDemoPageReader,
  ReaderError,
  type PageReader,
} from '@clinickel/adapters';
import {
  dateOfBirthFromAge,
  newId,
  todayInIndia,
  type Actor,
  type StaffRole,
} from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { createLogger } from '../logger.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { workOutbox } from '../pipeline/outbox.ts';
import { savePrescription } from '../prescribing/prescriptions.ts';
import { referenceFor } from '../prescribing/reference.ts';
import { keepPage, listPages } from './pages.ts';
import { readerFor } from './reader.ts';
import { askReading, paperEvents, readPageJob } from './reading.ts';

let test: TestDatabase;
/** What the reader does next; each test sets it. */
let answer: PageReader['read'];
const demo = createDemoPageReader();
const reader: PageReader = { model: 'test-reader', demonstration: false, read: (p) => answer(p) };
const readers = readerFor(reader);
const logger = createLogger('error');

const as = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});
const doctor = as('doctor');

let numbers = 8000;
async function page() {
  numbers += 1;
  const { patientId } = await execute(test.database, registerPatient, {
    actor: doctor,
    input: {
      fullName: `Reading Patient ${String(numbers)}`,
      phone: `+91555000${String(numbers)}`,
      sex: 'female',
      dateOfBirth: dateOfBirthFromAge(30, todayInIndia(new Date())),
      dateOfBirthEstimated: false,
      preferredLanguage: 'en',
    },
  });
  await execute(test.database, keepPage, {
    actor: doctor,
    input: {
      patientId,
      date: todayInIndia(new Date()),
      image: '/9j/AAAA',
      width: 600,
      height: 800,
      edges: 'found',
      sharpness: 'sharp',
      glare: 'none',
    },
  });
  const [saved] = (await list(patientId)).pages;
  return { patientId, id: saved?.id ?? '' };
}

const list = (patientId: string) =>
  query(test.database, listPages(readers, referenceFor(createDemoDrugCatalogue())), {
    actor: doctor,
    input: { patientId },
  });
const readingOf = async (patientId: string) => (await list(patientId)).pages[0]?.reading;
const ask = (id: string, actor = doctor) =>
  execute(test.database, askReading(readers), { actor, input: { id } });
const waitFor = (patientId: string, status: string) =>
  vi.waitFor(async () => expect((await readingOf(patientId))?.status).toBe(status), {
    timeout: 60_000,
    interval: 250,
  });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  await workOutbox(test.database, paperEvents(test.database), logger);
  await test.database.jobs.workReads((job) =>
    readPageJob({ database: test.database, readers, logger }, job),
  );
}, 120_000);
afterAll(() => test.database.close());

describe('reading a photographed page', () => {
  it('waits, then keeps a tidied draft that a doctor sees', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const sent: unknown[] = [];
    answer = async (given) => {
      sent.push(given);
      await held;
      return demo.read(given);
    };
    const { patientId, id } = await page();
    await ask(id);
    expect(await readingOf(patientId)).toEqual({ status: 'waiting' });
    // Asking again while it waits does not read it twice.
    await ask(id);
    release();
    await waitFor(patientId, 'read');

    const reading = await readingOf(patientId);
    if (reading?.status !== 'read') throw new Error('not read');
    expect(reading.demonstration).toBe(false);
    expect(reading.draft.medicines[2]?.name).toMatchObject({ text: '', confidence: 'unreadable' });
    // Only the picture goes out.
    expect(sent).toEqual([{ image: '/9j/AAAA', width: 600, height: 800 }]);
    const log = await query(test.database, readAudit, {
      actor: as('owner'),
      input: { entityId: patientId },
    });
    expect(JSON.stringify(log)).not.toContain('Febrinil');
    // A page already read is not sent again.
    await ask(id);
    expect(sent).toHaveLength(1);
  }, 90_000);

  it("says what each medicine may be, with the asking doctor's own habit as a hint", async () => {
    answer = demo.read;
    const { patientId, id } = await page();
    await execute(test.database, savePrescription, {
      actor: doctor,
      input: {
        patientId,
        date: todayInIndia(new Date()),
        seen: { items: [], advice: '' },
        prescription: {
          items: [
            {
              id: newId(),
              brand: 'Febrinil',
              salts: [{ name: 'Paracetamol', strength: '650 mg' }],
              form: 'tablet',
              dose: '1 tablet',
              frequency: '1-0-1',
              food: 'after_food',
              duration: { count: 3, unit: 'days' },
              instructions: '',
            },
          ],
          advice: '',
        },
      },
      idempotencyKey: newId(),
    });
    await ask(id);
    await waitFor(patientId, 'read');
    const reading = await readingOf(patientId);
    if (reading?.status !== 'read') throw new Error('not read');
    expect(reading.databaseSearched).toBe(true);
    const [febrinil, cetzen, unread] = reading.matches;
    expect(febrinil).toMatchObject({
      suggested: { times: 1, medicine: { brand: 'Febrinil' } },
      doubts: [],
    });
    expect(cetzen?.doubts).toEqual(expect.arrayContaining(['look_alike', 'unsure_reading']));
    expect(unread).toMatchObject({ suggested: null, others: [], doubts: ['name_unread'] });

    // Another doctor's habits say nothing.
    const other = await query(test.database, listPages(readers, referenceFor(undefined)), {
      actor: as('doctor'),
      input: { patientId },
    });
    const shown = other.pages[0]?.reading;
    if (shown?.status !== 'read') throw new Error('not read');
    expect(shown.databaseSearched).toBe(false);
    expect(shown.matches[0]).toMatchObject({ suggested: null, doubts: ['not_found'] });
  }, 90_000);

  it('says why a page was not read, and lets it be asked again', async () => {
    answer = () => Promise.reject(new ReaderError('refused'));
    const { patientId, id } = await page();
    await ask(id);
    await waitFor(patientId, 'failed');
    expect(await readingOf(patientId)).toEqual({ status: 'failed', why: 'refused' });

    answer = demo.read;
    await ask(id);
    await waitFor(patientId, 'read');
  }, 90_000);

  it('goes on waiting while the reader cannot be reached', async () => {
    answer = () => Promise.reject(new ReaderError('unreachable'));
    const { patientId, id } = await page();
    const requested = vi.fn(() => Promise.reject(new ReaderError('unreachable')));
    answer = requested;
    await ask(id);
    await vi.waitFor(() => expect(requested).toHaveBeenCalled(), { timeout: 60_000 });
    expect(await readingOf(patientId)).toEqual({ status: 'waiting' });
  }, 90_000);

  it('is for doctors, and only where a reader is set up', async () => {
    const { patientId, id } = await page();
    await expect(ask(id, as('receptionist'))).rejects.toMatchObject({ code: 'forbidden' });
    const none = readerFor(undefined);
    await expect(
      execute(test.database, askReading(none), { actor: doctor, input: { id } }),
    ).rejects.toMatchObject({ code: 'conflict' });
    const shown = await query(test.database, listPages(none, referenceFor(undefined)), {
      actor: doctor,
      input: { patientId },
    });
    expect(shown.reader).toBe('not_set_up');
  });

  it('never gives a real clinic the demonstration reader', () => {
    expect(readerFor(demo)(newId())).toBeUndefined();
    expect(readerFor(demo)(DEMO_CLINIC_ID)).toBe(demo);
  });
});
