/** A hub and a cloud, each with its own database, speaking over the cloud's real routes. */
import {
  emptyNote,
  emptyPrescription,
  newId,
  todayInIndia,
  weekdayOf,
  type Actor,
  type StaffRole,
} from '@clinickel/core';
import {
  findBrokenAuditEntries,
  listMemberships,
  SCHEMA_VERSION,
  searchAudit,
} from '@clinickel/db';
import type { TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { recordConsent, withdrawConsent } from '../consent/commands.ts';
import { readConsent } from '../consent/queries.ts';
import { medicineOperations } from '../prescribing/medicines.ts';
import { referenceFor } from '../prescribing/reference.ts';
import { signingOperations } from '../prescribing/sign.ts';
import { readPrescriptions, savePrescription } from '../prescribing/prescriptions.ts';
import { readHabits, removeTemplate, saveTemplate } from '../prescribing/templates.ts';
import { lineOf } from '../prescribing/sample.ts';
import { addClinicalEntry, endClinicalEntry, saveVisitNote } from '../encounters/commands.ts';
import { readClinicalSummary, readVisitNotes } from '../encounters/queries.ts';
import { addStaff, updateStaff } from '../identity/commands.ts';
import { setOpeningHours } from '../identity/setup.ts';
import { bookAppointment, cancelAppointment, markAppointment } from '../appointments/commands.ts';
import { addHoliday, cancelHoliday, setDoctorSchedule } from '../schedule/commands.ts';
import { mergePatients } from '../patients/commands.ts';
import { checkIn, moveToken } from '../queue/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { syncOnce, type CloudLink } from './exchange.ts';
import { revokeHub } from './hubs.ts';
import { newHubKey } from './key.ts';
import {
  clinicId,
  contents,
  edit,
  nameOf,
  owner,
  register,
  startPair,
  type Cloud,
} from './testing.ts';

const SLOW = 180_000;

let cloud: TestDatabase;
let hub: TestDatabase;
let app: Cloud;
let link: CloudLink;
let key: string;
let hubId: string;

const rename = (at: TestDatabase, patientId: string, fullName: string) =>
  edit(at, patientId, { fullName });

const sync = () => syncOnce(hub.database, clinicId, link);
async function expectSame() {
  expect(await contents(hub)).toEqual(await contents(cloud));
}

beforeAll(async () => {
  ({ cloud, hub, app, link, key, hubId } = await startPair());
}, SLOW);

afterAll(async () => {
  await cloud.database.close();
  await hub.database.close();
});

describe('sync between a hub and the cloud', () => {
  it(
    'fills an empty hub, carrying on from where the line was cut',
    async () => {
      let pulls = 0;
      // More than one page of records, and the clinic they all refer to changed after them.
      await cloud.asOwner(
        `insert into patients (clinic_id, full_name, phone, sex)
         select $1, 'Bulk ' || n, '+915550009000', 'other' from generate_series(1, 250) n`,
        [clinicId],
      );
      await cloud.asOwner(`update clinics set name = 'Renamed Last' where id = $1`, [clinicId]);
      const failing: CloudLink = {
        pull: async (after) => {
          if (pulls++ > 0) throw new Error('line cut');
          return link.pull(after);
        },
        push: (changes, more) => link.push(changes, more),
        pullLog: (after) => link.pullLog(after),
        pushLog: (entries) => link.pushLog(entries),
      };
      await expect(syncOnce(hub.database, clinicId, failing)).rejects.toThrow('line cut');
      const [state] = await hub.asOwner<{ pulled_seq: string }>(
        'select pulled_seq from sync_state',
      );
      expect(Number(state?.pulled_seq)).toBeGreaterThan(0);

      const result = await sync();
      expect(result).toMatchObject({ sent: 0, held: 0 });
      await expectSame();
      expect((await contents(hub))['patients']?.length).toBeGreaterThan(250);
    },
    SLOW,
  );

  it(
    'carries a photo of paper as it was taken',
    async () => {
      const patientId = await register(hub, 'Photographed At Hub', '+915550003090');
      const image = `/9j/${'A'.repeat(599_000)}`;
      await hub.asOwner(
        `insert into paper_pages (id, clinic_id, patient_id, membership_id, date, image, width,
           height, edges, sharpness, glare)
         values (gen_random_uuid(), $1, $2, gen_random_uuid(), current_date, $3, 900, 1200,
           'found', 'sharp', 'none')`,
        [clinicId, patientId, image],
      );
      await sync();
      expect(await cloud.asOwner('select image from paper_pages')).toEqual([{ image }]);
      await expectSame();
    },
    SLOW,
  );

  it('has nothing to do a second time', async () => {
    const nothing = { received: 0, sent: 0, held: 0, logReceived: 0, logSent: 0 };
    expect(await sync()).toEqual(nothing);
  });

  it(
    'carries changes both ways, including removals and ledgers',
    async () => {
      const atHub = await register(hub, 'Made At Hub', '+915550003001');
      const atCloud = await register(cloud, 'Made At Cloud', '+915550003002');
      await execute(hub.database, recordConsent, {
        actor: owner,
        input: {
          patientId: atHub,
          purpose: 'care',
          language: 'en',
          method: 'verbal',
          guardian: null,
          noticeLanguage: 'en',
          noticeVersion: 1,
        },
      });
      // Edited after the consent was recorded, so the consent is read before its patient.
      await rename(hub, atHub, 'Renamed At Hub');
      const [branch] = await hub.asOwner<{ id: string }>('select id from branches limit 1');
      const hours = (periods: { day: number; opens: string; closes: string }[]) =>
        execute(hub.database, setOpeningHours, {
          actor: owner,
          input: { branchId: branch?.id ?? '', periods },
        });
      await hours([{ day: 1, opens: '08:00', closes: '12:00' }]);

      expect((await sync()).held).toBe(0);
      expect(await nameOf(cloud, atHub)).toBe('Renamed At Hub');
      expect(await nameOf(hub, atCloud)).toBe('Made At Cloud');
      await expectSame();

      await hours([{ day: 2, opens: '10:00', closes: '14:00' }]);
      expect((await sync()).held).toBe(0);
      await expectSame();
    },
    SLOW,
  );

  it(
    'keeps every clinical entry of both sides, so that no allergy is lost',
    async () => {
      const patientId = await register(hub, 'Allergic Twice', '+915550003090');
      const add = (at: TestDatabase, name: string) =>
        execute(at.database, addClinicalEntry, {
          actor: owner,
          input: { patientId, kind: 'allergy', name },
        });
      const { id: first } = await add(hub, 'Penicillin');
      await sync();
      // Apart: one side takes it off, the other records it again and another beside it.
      await execute(hub.database, endClinicalEntry, {
        actor: owner,
        input: { entryId: first, reason: 'mistake' },
      });
      await execute(cloud.database, endClinicalEntry, {
        actor: owner,
        input: { entryId: first, reason: 'stopped' },
      });
      await add(cloud, 'Penicillin');
      await add(cloud, 'Sulfa');
      expect((await sync()).held).toBe(0);
      await expectSame();
      for (const at of [hub, cloud]) {
        const { allergies, ended } = await query(at.database, readClinicalSummary, {
          actor: owner,
          input: { patientId },
        });
        expect(allergies.entries.map((one) => one.name).sort()).toEqual(['Penicillin', 'Sulfa']);
        expect(ended).toHaveLength(1);
      }
    },
    SLOW,
  );

  it(
    'joins the sections of a visit note written on both sides',
    async () => {
      const patientId = await register(hub, 'Noted Twice', '+915550003091');
      await sync();
      const date = todayInIndia(new Date());
      const save = (at: TestDatabase, part: Partial<ReturnType<typeof emptyNote>>) =>
        execute(at.database, saveVisitNote, {
          actor: owner,
          input: { patientId, date, seen: emptyNote(), note: { ...emptyNote(), ...part } },
        });
      // Apart: each makes the row for a section, and both make one for the plan.
      await save(hub, { complaints: 'Fever', plan: 'Rest' });
      await save(cloud, { diagnosis: 'Viral', plan: 'Fluids' });
      expect((await sync()).held).toBe(0);
      await expectSame();
      for (const at of [hub, cloud]) {
        const { mine } = await query(at.database, readVisitNotes, {
          actor: owner,
          input: { patientId },
        });
        expect(mine).toMatchObject({ complaints: 'Fever', diagnosis: 'Viral', plan: 'Fluids' });
      }
    },
    SLOW,
  );

  it(
    'keeps one prescription whole when both sides write one',
    async () => {
      const patientId = await register(hub, 'Prescribed Twice', '+915550003093');
      await sync();
      const date = todayInIndia(new Date());
      const save = (at: TestDatabase, brand: string) =>
        execute(at.database, savePrescription, {
          actor: owner,
          input: {
            patientId,
            date,
            seen: emptyPrescription(),
            prescription: {
              advice: '',
              items: [{ ...lineOf(newId()), brand }],
            },
          },
        });
      await save(hub, 'Hubmade');
      await save(cloud, 'Cloudmade');
      expect((await sync()).held).toBe(0);
      await expectSame();
      const { mine } = await query(hub.database, readPrescriptions, {
        actor: owner,
        input: { patientId },
      });
      // The later one, and never a mixture.
      expect(mine.items.map((line) => line.brand)).toEqual(['Cloudmade']);
    },
    SLOW,
  );

  it(
    'carries signed prescriptions both ways, and keeps both sides signed apart',
    async () => {
      const patientId = await register(hub, 'Signed Twice', '+915550003095');
      await sync();
      const date = todayInIndia(new Date());
      const { sign } = signingOperations(referenceFor(undefined));
      const member = await hub.database.withTenant(clinicId, async (tx) =>
        (await listMemberships(tx)).find((one) => one.roles.includes('doctor')),
      );
      if (!member) throw new Error('The clinic has no doctor');
      const signer: Actor = { ...owner, staffId: member.id } as Actor;
      for (const [at, brand] of [
        [hub, 'Hubsigned'],
        [cloud, 'Cloudsigned'],
      ] as const) {
        const prescription = { advice: '', items: [{ ...lineOf(newId()), brand }] };
        await execute(at.database, savePrescription, {
          actor: signer,
          input: { patientId, date, seen: emptyPrescription(), prescription },
        });
        await execute(at.database, sign, {
          actor: signer,
          input: {
            patientId,
            date,
            prescription,
            checked: ['database_missing:', 'allergies_not_recorded:'],
          },
        });
      }
      expect((await sync()).held).toBe(0);
      await expectSame();
      const { signed } = await query(hub.database, readPrescriptions, {
        actor: owner,
        input: { patientId },
      });
      // Nothing signed is lost; the later of the two stands.
      expect(
        signed.map((one) => [one.prescription.items[0]?.brand, one.version, one.current]),
      ).toEqual([
        ['Cloudsigned', 1, true],
        ['Hubsigned', 1, false],
      ]);
    },
    SLOW,
  );

  it(
    'carries a template to the other side, and its removal back',
    async () => {
      const prescription = { items: [{ ...lineOf(newId()), brand: 'Templated' }], advice: '' };
      const { id } = await execute(hub.database, saveTemplate, {
        actor: owner,
        input: { name: 'Synced', prescription },
      });
      expect((await sync()).held).toBe(0);
      await expectSame();
      const at = async (side: TestDatabase) =>
        (await query(side.database, readHabits, { actor: owner, input: {} })).templates;
      expect(await at(cloud)).toEqual([{ id, name: 'Synced', prescription }]);
      await execute(cloud.database, removeTemplate, { actor: owner, input: { templateId: id } });
      await sync();
      expect(await at(hub)).toEqual([]);
    },
    SLOW,
  );

  it(
    'carries the medicines a clinic adds, and one taken off, both ways',
    async () => {
      const { add, remove, list } = medicineOperations(referenceFor(undefined));
      const addAt = async (at: TestDatabase, brand: string) =>
        (
          await execute(at.database, add, {
            actor: owner,
            input: { brand, salts: [{ name: 'Salt', strength: '5 mg' }], form: 'tablet' },
          })
        ).id;
      const atHub = await addAt(hub, 'Hubmade');
      await addAt(cloud, 'Cloudmade');
      expect((await sync()).held).toBe(0);
      await expectSame();
      await execute(cloud.database, remove, { actor: owner, input: { medicineId: atHub } });
      await sync();
      await expectSame();
      for (const at of [hub, cloud]) {
        const { medicines } = await query(at.database, list, { actor: owner, input: {} });
        expect(medicines.map((one) => one.brand)).toEqual(['Cloudmade']);
      }
    },
    SLOW,
  );

  it(
    'keeps the later of two changes to one record, on both sides',
    async () => {
      const first = await register(hub, 'Twice Changed', '+915550003003');
      const second = await register(hub, 'Also Changed', '+915550003004');
      await sync();
      await rename(hub, first, 'Hub Earlier');
      await rename(cloud, first, 'Cloud Later');
      await rename(cloud, second, 'Cloud Earlier');
      await rename(hub, second, 'Hub Later');
      await sync();
      for (const at of [hub, cloud]) {
        expect(await nameOf(at, first)).toBe('Cloud Later');
        expect(await nameOf(at, second)).toBe('Hub Later');
      }
      await expectSame();
    },
    SLOW,
  );

  it('treats a page delivered twice, or whose answer was lost, as once', async () => {
    const id = await register(hub, 'Sent Twice', '+915550003005');
    let lost = true;
    const forgetful: CloudLink = {
      ...link,
      pull: (after) => link.pull(after),
      push: async (changes, more) => {
        const answer = await link.push(changes, more);
        if (lost) {
          lost = false;
          throw new Error('answer lost');
        }
        return answer;
      },
    };
    await expect(syncOnce(hub.database, clinicId, forgetful)).rejects.toThrow('answer lost');
    await rename(cloud, id, 'Changed Since');
    await sync();
    expect(await nameOf(cloud, id)).toBe('Changed Since');
    await expectSame();
  });

  it(
    'sets aside a change that cannot be applied, and carries the rest',
    async () => {
      const person = {
        fullName: 'Hired Twice',
        phone: '+915550003100',
        roles: ['receptionist' as const],
        branches: 'all' as const,
      };
      await execute(hub.database, addStaff, { actor: owner, input: person });
      await execute(cloud.database, addStaff, { actor: owner, input: person });
      const id = await register(hub, 'Still Arrives', '+915550003006');

      // One on each side, and both reported.
      expect((await sync()).held).toBe(2);
      expect(await nameOf(cloud, id)).toBe('Still Arrives');
      expect((await sync()).held).toBe(2);

      // Only a person can say which is right: changing one number lets both through.
      const [made] = await hub.asOwner<{ id: string }>(
        `select m.id from memberships m join users u on u.id = m.user_id where u.phone = $1`,
        [person.phone],
      );
      await execute(hub.database, updateStaff, {
        actor: owner,
        input: { ...person, phone: '+915550003109', staffId: made?.id ?? '', active: true },
      });
      await sync();
      expect((await sync()).held).toBe(0);
      await expectSame();
    },
    SLOW,
  );

  it('ends the sessions of a person switched off on the other side', async () => {
    const person = {
      fullName: 'Leaving Soon',
      phone: '+915550003101',
      roles: ['receptionist' as const],
      branches: 'all' as const,
    };
    const { staffId } = await execute(cloud.database, addStaff, { actor: owner, input: person });
    await sync();
    const deviceId = newId();
    await hub.asOwner(
      `insert into devices (id, clinic_id, secret_hash, name, last_seen_at)
       values ($1, $2, 'x', 'Desk', now())`,
      [deviceId, clinicId],
    );
    await hub.asOwner(
      `insert into sessions
         (clinic_id, membership_id, device_id, token_hash, method, started_at, last_used_at)
       values ($1, $2, $3, 'x', 'otp', now(), now())`,
      [clinicId, staffId, deviceId],
    );
    await execute(cloud.database, updateStaff, {
      actor: owner,
      input: { ...person, staffId, active: false },
    });
    await sync();
    const [session] = await hub.asOwner<{ ended: boolean }>(
      'select ended_at is not null as ended from sessions where membership_id = $1',
      [staffId],
    );
    expect(session?.ended).toBe(true);
  });
});

describe('changes made on both sides while apart', () => {
  const apart = async () => expect((await sync()).held).toBe(0);
  const settle = async () => {
    await apart();
    await apart();
    await expectSame();
  };
  const patient = async (at: TestDatabase, id: string) =>
    (
      await at.asOwner<{ full_name: string; phone: string; merged_into_id: string | null }>(
        'select full_name, phone, merged_into_id from patients where id = $1',
        [id],
      )
    )[0];
  const merge = (at: TestDatabase, keepId: string, duplicateId: string) =>
    execute(at.database, mergePatients, { actor: owner, input: { keepId, duplicateId } });
  const systemEntries = async (entityId: string) =>
    (
      await cloud.asOwner<{ action: string }>(
        `select action from audit_log where actor_kind = 'system' and entity_id = $1`,
        [entityId],
      )
    ).map((entry) => entry.action);

  it('keeps each field’s later change, and both values in the log', async () => {
    const id = await register(hub, 'Field By Field', '+915550004001');
    await sync();
    await edit(hub, id, { fullName: 'Name From Hub' });
    await edit(cloud, id, { phone: '+915550004002', preferredLanguage: 'hi' });
    await edit(hub, id, { preferredLanguage: 'mr' });
    await settle();
    for (const at of [hub, cloud]) {
      expect(await patient(at, id)).toMatchObject({
        full_name: 'Name From Hub',
        phone: '+915550004002',
      });
      const logged = await at.asOwner<{ after: unknown }>(
        `select after_data from audit_log where action = 'patient.update' and entity_id = $1`,
        [id],
      );
      expect(JSON.stringify(logged)).toContain('"hi"');
      expect(JSON.stringify(logged)).toContain('"mr"');
    }
  });

  it('counts a change as later than the value it was made over, whatever the clock', async () => {
    const id = await register(hub, 'Fast Clock', '+915550004003');
    await edit(hub, id, { fullName: 'From The Future' });
    await hub.asOwner(
      `update patients set field_times = '{"full_name": 9000000000000000}' where id = $1`,
      [id],
    );
    await sync();
    await edit(cloud, id, { fullName: 'Corrected Since' });
    await settle();
    expect((await patient(hub, id))?.full_name).toBe('Corrected Since');
  });

  it('lets a withdrawal stand over an agreement that had not seen it', async () => {
    const id = await register(hub, 'Two Minds', '+915550004004');
    const agree = (at: TestDatabase) =>
      execute(at.database, recordConsent, {
        actor: owner,
        input: {
          patientId: id,
          purpose: 'care',
          language: 'en',
          method: 'verbal',
          guardian: null,
          noticeLanguage: 'en',
          noticeVersion: 1,
        },
      });
    const stateAt = async (at: TestDatabase) =>
      (
        await query(at.database, readConsent, { actor: owner, input: { patientId: id } })
      ).purposes.find((one) => one.purpose === 'care')?.state;

    await agree(hub);
    await sync();
    await execute(hub.database, withdrawConsent, {
      actor: owner,
      input: { patientId: id, purpose: 'care', language: 'en', method: 'verbal', guardian: null },
    });
    // Later by the clock, but taken where the withdrawal was not yet known.
    await agree(cloud);
    await settle();
    expect(await stateAt(hub)).toBe('withdrawn');
    expect(await stateAt(cloud)).toBe('withdrawn');

    // Agreed again knowing of it.
    await agree(cloud);
    await settle();
    expect(await stateAt(hub)).toBe('given');
  });

  it('keeps only the later of two merges that point at each other', async () => {
    const one = await register(hub, 'Loop One', '+915550004005');
    const two = await register(hub, 'Loop Two', '+915550004006');
    await sync();
    await merge(hub, one, two);
    await merge(cloud, two, one);
    await settle();
    for (const at of [hub, cloud]) {
      expect((await patient(at, one))?.merged_into_id).toBe(two);
      expect((await patient(at, two))?.merged_into_id).toBeNull();
    }
    expect(await systemEntries(two)).toContain('patient.unmerge');
  });

  it('keeps the later of two opening periods that overlap', async () => {
    const [branch] = await hub.asOwner<{ id: string }>('select id from branches limit 1');
    const branchId = branch?.id ?? '';
    const hours = (at: TestDatabase, opens: string, closes: string) =>
      execute(at.database, setOpeningHours, {
        actor: owner,
        input: { branchId, periods: [{ day: 3, opens, closes }] },
      });
    await hours(hub, '08:00', '12:00');
    await hours(cloud, '09:00', '13:00');
    await settle();
    const found = await hub.asOwner('select opens, closes from opening_periods where day = 3');
    expect(found).toEqual([{ opens: '09:00', closes: '13:00' }]);
    expect(await systemEntries(branchId)).not.toEqual([]);
  });

  it('carries schedules and holidays, the later week winning as a whole', async () => {
    const [branch] = await hub.asOwner<{ id: string }>('select id from branches limit 1');
    const [doctor] = await hub.asOwner<{ id: string }>(
      `select id from memberships where active and 'doctor' = any(roles) order by id limit 1`,
    );
    const where = { branchId: branch?.id ?? '', staffId: doctor?.id ?? '' };
    const week = (at: TestDatabase, day: number) =>
      execute(at.database, setDoctorSchedule, {
        actor: owner,
        input: {
          ...where,
          sessions: [
            {
              day,
              starts: '09:00',
              ends: '10:00',
              slotMinutes: 10,
              walkInQuota: 0,
              onlineQuota: 0,
            },
          ],
        },
      });
    const { id } = (await execute(hub.database, addHoliday, {
      actor: owner,
      input: { staffId: null, branchId: null, from: '2099-01-01', to: '2099-01-02', reason: 'Off' },
    })) as { id: string };
    await week(hub, 1);
    await week(cloud, 2);
    await settle();
    const days = async (at: TestDatabase) =>
      at.asOwner<{ day: number }>(
        `select (s -> 'day')::int as day from doctor_schedules,
           jsonb_array_elements(sessions) s where membership_id = $1`,
        [where.staffId],
      );
    expect(await days(hub)).toEqual([{ day: 2 }]);
    expect(await days(cloud)).toEqual([{ day: 2 }]);

    await execute(cloud.database, cancelHoliday, { actor: owner, input: { holidayId: id } });
    await settle();
    for (const at of [hub, cloud]) {
      expect(await at.asOwner('select active from holidays where id = $1', [id])).toEqual([
        { active: false },
      ]);
    }
  });

  it('carries appointments, the later change to one standing', async () => {
    const [branch] = await hub.asOwner<{ id: string }>('select id from branches limit 1');
    const [doctor] = await hub.asOwner<{ id: string }>(
      `select id from memberships where active and 'doctor' = any(roles) order by id limit 1`,
    );
    const [person] = await hub.asOwner<{ id: string }>(
      'select id from patients where merged_into_id is null limit 1',
    );
    // The week left by the test above sits on Tuesdays.
    let date = '';
    for (let days = 1; !date && days < 9; days += 1) {
      const next = todayInIndia(new Date(Date.now() + days * 86_400_000));
      if (weekdayOf(next) === 2) date = next;
    }
    const { appointmentId } = (await execute(hub.database, bookAppointment, {
      actor: owner,
      input: {
        patientId: person?.id,
        branchId: branch?.id,
        staffId: doctor?.id,
        date,
        time: '09:00',
        channel: 'phone',
      },
    })) as { appointmentId: string };
    await settle();
    const status = async (at: TestDatabase) =>
      at.asOwner<{ status: string }>('select status from appointments where id = $1', [
        appointmentId,
      ]);
    expect(await status(cloud)).toEqual([{ status: 'booked' }]);

    await execute(cloud.database, cancelAppointment, {
      actor: owner,
      input: { appointmentId, seen: { date, time: '09:00' }, reason: 'patient' },
    });
    await settle();
    expect(await status(hub)).toEqual([{ status: 'cancelled' }]);
    await expect(
      execute(hub.database, markAppointment, {
        actor: owner,
        input: { appointmentId, seen: { date, time: '09:00' }, noShow: true },
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('carries tokens from the hub, which alone gives and moves them', async () => {
    const [branch] = await hub.asOwner<{ id: string }>('select id from branches limit 1');
    const [doctor] = await hub.asOwner<{ id: string }>(
      `select id from memberships where active and 'doctor' = any(roles) order by id limit 1`,
    );
    const [person] = await hub.asOwner<{ id: string }>(
      'select id from patients where merged_into_id is null limit 1',
    );
    const input = {
      patientId: person?.id,
      branchId: branch?.id,
      staffId: doctor?.id,
      date: todayInIndia(new Date()),
    };
    await expect(execute(cloud.database, checkIn, { actor: owner, input })).rejects.toMatchObject({
      code: 'forbidden',
    });
    const { entryId } = (await execute(hub.database, checkIn, { actor: owner, input })) as {
      entryId: string;
    };
    await execute(hub.database, moveToken, {
      actor: owner,
      input: { entryId, from: 'waiting', to: 'consulting' },
    });
    await settle();
    expect(
      await cloud.asOwner('select number, status from queue_entries where id = $1', [entryId]),
    ).toEqual([{ number: 1, status: 'consulting' }]);
    await expectSame();
  });

  it('never leaves the clinic without an owner', async () => {
    const make = (fullName: string, phone: string) =>
      execute(cloud.database, addStaff, {
        actor: owner,
        input: { fullName, phone, roles: ['owner'], branches: 'all' },
      });
    const owners = async (at: TestDatabase) =>
      at.asOwner<{ id: string }>(
        `select id from memberships where active and 'owner' = any(roles) order by id`,
      );
    await make('Owner A', '+915550004101');
    await make('Owner B', '+915550004102');
    await sync();
    const [first, second, ...others] = await owners(cloud);
    const remove = async (at: TestDatabase, staffId: string) => {
      const [row] = await at.asOwner<{ fullName: string; phone: string; roles: StaffRole[] }>(
        `select m.full_name as "fullName", u.phone, m.roles,
           m.registration_number as "registrationNumber" from memberships m
         join users u on u.id = m.user_id where m.id = $1`,
        [staffId],
      );
      if (!row) throw new Error('No such owner');
      const input = { ...row, staffId, branches: 'all', active: false };
      await execute(at.database, updateStaff, { actor: owner, input });
    };
    // The demo clinic's own owners go first, leaving exactly two.
    for (const { id } of others) await remove(cloud, id);
    await sync();
    await remove(hub, second?.id ?? '');
    await remove(cloud, first?.id ?? '');
    await settle();
    expect(await owners(hub)).toEqual([{ id: first?.id }]);
    expect(await owners(cloud)).toEqual([{ id: first?.id }]);
    expect(await systemEntries(first?.id ?? '')).toContain('staff.update');
  });
});

describe('the audit log across sync', () => {
  /** Every entry, without the order it arrived in here. */
  const entries = async (at: TestDatabase) =>
    (
      await at.asOwner<{ entry: string }>(
        `select (to_jsonb(a) - 'position' - 'local')::text as entry from audit_log a order by id`,
      )
    ).map((row) => row.entry);
  const broken = (at: TestDatabase) => at.database.withTenant(clinicId, findBrokenAuditEntries);
  const history = async (at: TestDatabase, patientId: string) => {
    const input = { entityId: patientId, kind: 'changes' };
    return (await query(at.database, readAudit, { actor: owner, input })).entries;
  };

  it(
    'shows on both sides who changed what, with each origin’s chain whole',
    async () => {
      const id = await register(hub, 'Logged At Hub', '+915550003007');
      await sync();
      await rename(cloud, id, 'Renamed At Cloud');
      await sync();

      for (const at of [hub, cloud]) {
        expect(await history(at, id)).toMatchObject([
          { action: 'patient.update', after: { fullName: 'Renamed At Cloud' } },
          { action: 'patient.register', after: { fullName: 'Logged At Hub' } },
        ]);
        expect(await broken(at)).toEqual([]);
      }
      // Reading the history above was itself recorded, on each side.
      await sync();
      expect(await entries(hub)).toEqual(await entries(cloud));
      const [chains] = await hub.asOwner<{ origins: number }>(
        'select count(distinct origin)::int as origins from audit_log',
      );
      expect(chains?.origins).toBe(2);
    },
    SLOW,
  );

  it(
    'keeps entries once when the answer is lost, and pages through them by time',
    async () => {
      await register(hub, 'Logged Once', '+915550003008');
      const forgetful: CloudLink = {
        ...link,
        pushLog: async (sent) => {
          await link.pushLog(sent);
          throw new Error('answer lost');
        },
      };
      await expect(syncOnce(hub.database, clinicId, forgetful)).rejects.toThrow('answer lost');
      expect((await sync()).logSent).toBeGreaterThan(0);
      expect(await entries(hub)).toEqual(await entries(cloud));

      const all = await entries(cloud);
      const seen: string[] = [];
      for (let before: string | undefined; ;) {
        const page = await cloud.database.withTenant(clinicId, (tx) =>
          searchAudit(tx, { before }, 2),
        );
        if (page.length === 0) break;
        seen.push(...page.map((row) => row.id));
        before = page.at(-1)?.id;
      }
      expect(seen).toHaveLength(all.length);
      expect(new Set(seen).size).toBe(all.length);
    },
    SLOW,
  );

  it('still sends what it wrote under an earlier server ID, as after a restore', async () => {
    await register(hub, 'Before Restore', '+915550003009');
    await hub.asOwner(
      `create or replace function app.server_id() returns uuid language sql stable
       as $$ select '${newId()}'::uuid $$`,
    );
    await register(hub, 'After Restore', '+915550003010');
    await sync();
    await sync();
    expect(await entries(hub)).toEqual(await entries(cloud));
    expect(await broken(cloud)).toEqual([]);
  });

  it('finds tampering with an entry received from elsewhere', async () => {
    const [theirs] = await cloud.asOwner<{ id: string; seq: number }>(
      `select id, seq::int as seq from audit_log where origin <> app.server_id()
       order by position limit 1`,
    );
    await cloud.asOwner(`update audit_log set action = 'clinic.read' where id = $1`, [theirs?.id]);
    expect(await broken(cloud)).toContain(theirs?.seq);
    expect(await broken(hub)).toEqual([]);
  });

  it('refuses entries from a hub in the cloud’s own chain, or for another clinic', async () => {
    const [own] = await cloud.asOwner<{ entry: Record<string, unknown> }>(
      `select to_jsonb(a) - 'position' - 'local' as entry from audit_log a
       where origin = app.server_id() order by position limit 1`,
    );
    const push = (entry: object) =>
      app.request('/api/sync/push-log', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ schema: SCHEMA_VERSION, entries: [JSON.stringify(entry)] }),
      });
    const before = await entries(cloud);
    expect((await push({ ...own?.entry, id: newId() })).status).toBe(422);
    const elsewhere = { ...own?.entry, id: newId(), origin: newId(), clinic_id: newId() };
    expect((await push(elsewhere)).status).toBe(500);
    expect(await entries(cloud)).toEqual(before);
  });
});

describe('what the cloud refuses', () => {
  const post = (path: string, body: object, hubKey = key) =>
    app.request(path, {
      method: 'POST',
      headers: { authorization: `Bearer ${hubKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const pull = { schema: SCHEMA_VERSION, after: 0 };

  it('a request without a registered key', async () => {
    expect((await post('/api/sync/pull', pull, '')).status).toBe(401);
    expect((await post('/api/sync/pull', pull, newHubKey(clinicId).key)).status).toBe(401);
    // The right secret under another clinic's ID finds nothing.
    const moved = `${newId()}.${key.split('.')[1]}`;
    expect((await post('/api/sync/pull', pull, moved)).status).toBe(401);
  });

  it('a hub on another version', async () => {
    const response = await post('/api/sync/pull', { ...pull, schema: SCHEMA_VERSION - 1 });
    expect(response.status).toBe(409);
  });

  it('records for another clinic, unknown kinds and removals of patients', async () => {
    const [patient] = await cloud.asOwner<{ data: Record<string, unknown> }>(
      'select to_jsonb(p) as data from patients p limit 1',
    );
    const change = {
      table: 'patients',
      key: { id: newId() },
      deleted: false,
      changedAt: '2030-01-01T00:00:00+00:00',
      data: { ...patient?.data, id: newId(), clinic_id: newId() },
    };
    const push = (one: object) =>
      post('/api/sync/push', { schema: SCHEMA_VERSION, changes: [one], more: false });
    const before = await contents(cloud);
    expect((await push(change)).status).toBe(500);
    expect((await push({ ...change, table: 'sessions' })).status).toBe(422);
    const removal = { ...change, key: { id: patient?.data['id'] }, deleted: true, data: null };
    expect((await push(removal)).status).toBe(500);
    expect(await contents(cloud)).toEqual(before);
  });

  it('a hub whose key the owner has revoked', async () => {
    await execute(cloud.database, revokeHub, { actor: owner, input: { hubId } });
    await expect(sync()).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});
