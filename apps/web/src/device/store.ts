/**
 * What this device keeps in IndexedDB: entries waiting to reach the hub (the outbox), visit notes,
 * prescriptions, handwriting and photos of paper made here and not yet saved on the hub, the patient records recently
 * shown here, and which of
 * them were shown with the hub out of reach.
 *
 * Records belong to one person with one set of roles, and go when that changes. Waiting entries, notes,
 * prescriptions, handwriting and recordings stay until they are sent or thrown away, and are sent only as the person who made them.
 */
import type {
  ClipType,
  ErrorCode,
  Identity,
  InkStroke,
  KeepPage,
  NoteText,
  PatientProfile,
  PatientSummary,
  PrescribingHabits,
  Prescription,
  RecordVitals,
} from '@clinickel/contracts';
import { newId } from '@clinickel/core';
import Dexie, { type EntityTable, type Table } from 'dexie';

export const KEEP_MS = 72 * 3_600_000;
export const KEEP_RECORDS = 200;

export type Owner = Pick<Identity, 'clinicId' | 'staffId' | 'roles'>;

interface EntryBase {
  /** The order of making, which is the order of sending. */
  seq: number;
  /** The idempotency key, the same on every attempt. */
  key: string;
  clinicId: string;
  staffId: string;
  staffName: string;
  madeAt: number;
  status: 'waiting' | 'refused';
  /** Why the hub refused it. */
  code?: ErrorCode;
}

export type PatientSummaryBody = Omit<PatientSummary, 'id' | 'registeredAt'> & {
  patientId?: string;
  /** The ID this device gave the patient it is registering. */
  newPatientId?: string;
  notDuplicates?: string[];
  seen?: Omit<PatientSummary, 'id' | 'registeredAt'>;
};

export interface CheckInBody {
  patientId: string;
  branchId: string;
  staffId: string;
  date: string;
  lastNumber: number;
}

/** Exactly what is sent, and where. */
type Request =
  | { path: '/api/patients/register' | '/api/patients/update'; body: PatientSummaryBody }
  | {
      path: '/api/vitals/record';
      body: RecordVitals;
      /** Who it is for, to show while it waits. Not sent. */
      label: string;
    }
  | {
      path: '/api/paper/keep';
      body: KeepPage;
      /** Who it is of, to show while it waits. Not sent. */
      label: string;
    }
  | {
      path: '/api/queue/check-in';
      body: CheckInBody;
      /** Who it is for, to show while it waits. Not sent. */
      label: string;
    };

export type Entry = EntryBase & Request;
export type PatientEntry = Extract<Entry, { body: PatientSummaryBody }>;
export const isPatientEntry = (entry: Entry): entry is PatientEntry =>
  entry.path === '/api/patients/register' || entry.path === '/api/patients/update';
export type VitalsEntry = Extract<Entry, { path: '/api/vitals/record' }>;
export const isVitalsEntry = (entry: Entry): entry is VitalsEntry =>
  entry.path === '/api/vitals/record';

export type PageEntry = Extract<Entry, { path: '/api/paper/keep' }>;
export const isPageEntry = (entry: Entry): entry is PageEntry => entry.path === '/api/paper/keep';

export type NewEntry = Request & Pick<EntryBase, 'key' | 'clinicId' | 'staffId' | 'staffName'>;

/** What was typed about a visit that the hub has not confirmed. Removed as soon as it has it. */
export interface Draft<T> {
  /** One for each writer, patient and date. */
  id: string;
  clinicId: string;
  staffId: string;
  staffName: string;
  patientId: string;
  /** To show while it waits. Not sent. */
  patientName: string;
  date: string;
  /** As the hub is believed to have it. */
  base: T;
  /** As it is on this screen. */
  text: T;
  /** A request that may have reached the hub, repeated exactly until it answers. */
  sending?: { key: string; seen: T; note: T } | undefined;
  status: 'waiting' | 'refused';
  code?: ErrorCode | undefined;
  /** The last attempt got no answer. */
  unreached?: boolean;
}

export type NoteDraft = Draft<NoteText>;
export type PrescriptionDraft = Draft<Prescription>;
export type InkDraft = Draft<InkStroke[]>;

/**
 * A recording of dictation, from when it is made until its words are in a note or thrown away. The
 * sound goes as soon as the words are written out.
 */
export interface Clip {
  seq: number;
  clinicId: string;
  staffId: string;
  patientId: string;
  /** When recording began: the order of the words. */
  madeAt: number;
  type: ClipType;
  /** Base64, until written out. */
  audio?: string | undefined;
  text?: string | undefined;
  /** The words are the simulator's, not what was said. */
  demonstration?: boolean;
  /** The service would not write it out. */
  refused?: boolean;
}

export interface Kept {
  patientId: string;
  savedAt: number;
  summary: PatientSummary;
  /** Present once the record's own page has been shown. */
  profile?: PatientProfile;
  /** When that page was read, which may be before the summary was. */
  profileAt?: number;
}

export interface Viewed {
  staffId: string;
  patientId: string;
  /** To the hour, so that looking again and again is one entry. */
  hour: number;
  at: number;
}

const holderOf = ({ clinicId, staffId, roles }: Owner) =>
  `${clinicId}:${staffId}:${[...roles].sort().join(',')}`;

export function createStore(name = 'clinickel', now: () => number = Date.now) {
  const db = new Dexie(name) as Dexie & {
    outbox: EntityTable<Entry, 'seq'>;
    records: EntityTable<Kept, 'patientId'>;
    views: Table<Viewed, [string, string, number]>;
    meta: Table<{ name: string; value: string }, string>;
    notes: Table<NoteDraft, string>;
    prescriptions: Table<PrescriptionDraft, string>;
    ink: Table<InkDraft, string>;
    clips: EntityTable<Clip, 'seq'>;
    /** A doctor's templates and usual medicines, which name no patient. */
    habits: Table<{ staffId: string; habits: PrescribingHabits }, string>;
  };
  db.version(1).stores({
    outbox: '++seq',
    records: 'patientId, savedAt',
    views: '[staffId+patientId+hour]',
    meta: 'name',
  });
  db.version(2).stores({ notes: 'id' });
  db.version(3).stores({ prescriptions: 'id' });
  db.version(4).stores({ habits: 'staffId' });
  db.version(5).stores({ ink: 'id' });
  db.version(6).stores({ clips: '++seq, patientId' });

  const holds = async (owner: Owner) => (await db.meta.get('holder'))?.value === holderOf(owner);

  /** Runs only for the person the records are kept for, so a late answer cannot put one back. */
  const forHolder = <T>(owner: Owner, work: () => Promise<T>, otherwise: T) =>
    db.transaction('rw', db.records, db.meta, db.views, db.habits, async () =>
      (await holds(owner)) ? await work() : otherwise,
    );

  async function prune() {
    await db.records
      .where('savedAt')
      .below(now() - KEEP_MS)
      .delete();
    const extra = (await db.records.count()) - KEEP_RECORDS;
    if (extra > 0) await db.records.orderBy('savedAt').limit(extra).delete();
  }

  return {
    db,

    /** Who is signed in now. Anyone else's records are removed. */
    holdFor(owner: Owner | null) {
      return db.transaction('rw', db.records, db.meta, db.habits, async () => {
        const next = owner ? holderOf(owner) : '';
        if ((await db.meta.get('holder'))?.value === next) return;
        await db.records.clear();
        await db.habits.clear();
        await db.meta.put({ name: 'holder', value: next });
      });
    },

    /** Records the hub has just shown. A list adds summaries without losing a full record. */
    remember(owner: Owner, patients: readonly PatientSummary[]) {
      return forHolder(
        owner,
        async () => {
          for (const summary of patients) {
            const { profile, profileAt = 0 } = (await db.records.get(summary.id)) ?? {};
            // A list does not renew the rest of a full record, so that still expires.
            const full = profile && profileAt >= now() - KEEP_MS ? { profile, profileAt } : {};
            await db.records.put({ ...full, patientId: summary.id, savedAt: now(), summary });
          }
          await prune();
        },
        undefined,
      );
    },

    rememberProfile(owner: Owner, profile: PatientProfile) {
      return forHolder(
        owner,
        async () => {
          const { patient } = profile;
          await db.records.put({
            patientId: patient.id,
            savedAt: now(),
            summary: patient,
            profile,
            profileAt: now(),
          });
          await prune();
        },
        undefined,
      );
    },

    /** An edit made here reached the hub. The copy is no newer for it in any other way. */
    patch(owner: Owner, summary: PatientSummary) {
      return forHolder(
        owner,
        async () => void (await db.records.update(summary.id, { summary })),
        undefined,
      );
    },

    /** What the hub last said of this doctor's templates and usual medicines. */
    rememberHabits(owner: Owner, habits: PrescribingHabits) {
      return forHolder(
        owner,
        async () => void (await db.habits.put({ staffId: owner.staffId, habits })),
        undefined,
      );
    },

    keptHabits(owner: Owner): Promise<PrescribingHabits | undefined> {
      return forHolder(owner, async () => (await db.habits.get(owner.staffId))?.habits, undefined);
    },

    /** Newest first. */
    recent(owner: Owner): Promise<Kept[]> {
      return forHolder(owner, async () => {
        await prune();
        return db.records.orderBy('savedAt').reverse().toArray();
      }, []);
    },

    /** The hub refused to show records: what was kept goes too. */
    forgetRecords: () => db.records.clear(),

    /** Kept records were shown with the hub out of reach. The activity log is told later. */
    sawOffline(owner: Owner, patientIds: readonly string[]) {
      return forHolder(
        owner,
        async () => {
          const at = now();
          const hour = Math.floor(at / 3_600_000);
          for (const patientId of patientIds) {
            const key: [string, string, number] = [owner.staffId, patientId, hour];
            if (!(await db.views.get(key))) {
              await db.views.add({ staffId: owner.staffId, patientId, hour, at });
            }
          }
        },
        undefined,
      );
    },

    add: (entry: NewEntry) =>
      db.outbox.add({ ...entry, madeAt: now(), status: 'waiting' } as Entry),
    entries: () => db.outbox.orderBy('seq').toArray(),
    discard: (seq: number) => db.outbox.delete(seq),
    retry: (seq: number) =>
      db.outbox
        .where('seq')
        .equals(seq)
        .modify((entry) => {
          entry.status = 'waiting';
          delete entry.code;
        }),
    /** A refused registration, sent again as someone the desk says is a different person. */
    separate: (seq: number, notDuplicates: string[]) =>
      db.outbox
        .where('seq')
        .equals(seq)
        .modify((entry) => {
          if (!isPatientEntry(entry)) return;
          entry.body = { ...entry.body, notDuplicates };
          // A different request from the refused one, so it has a key of its own.
          entry.key = newId();
          entry.status = 'waiting';
          delete entry.code;
        }),
  };
}

export type Store = ReturnType<typeof createStore>;

export const device = createStore();
