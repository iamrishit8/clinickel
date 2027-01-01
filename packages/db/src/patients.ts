/**
 * Patient records. A record merged into another keeps its own rows; reading the person means
 * reading every record in the group (`patientGroup`).
 */
import { and, asc, eq, ilike, inArray, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { patients } from './schema/index.ts';

export type PatientRow = typeof patients.$inferSelect;

export async function findPatient(tx: TenantTx, patientId: string) {
  const [row] = await tx.select().from(patients).where(eq(patients.id, patientId));
  return row;
}

const uuidList = (ids: string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/** The records in use that these records belong to: themselves unless merged. */
export async function currentPatients(tx: TenantTx, ids: string[]): Promise<PatientRow[]> {
  if (ids.length === 0) return [];
  // `union` rather than `union all`, so that even a loop made by two places merging ends.
  const up = sql`(
    with recursive up(id, merged_into_id) as (
      select id, merged_into_id from patients where id in (${uuidList(ids)})
      union
      select p.id, p.merged_into_id from patients p join up on p.id = up.merged_into_id
    )
    select id from up where merged_into_id is null
  )`;
  return tx
    .select()
    .from(patients)
    .where(sql`${patients.id} in ${up}`)
    .orderBy(asc(patients.fullName), asc(patients.id));
}

/** For each of these records, the ID of the record in use that it belongs to. */
async function currentIds(tx: TenantTx, ids: string[]): Promise<Map<string, string>> {
  const result = (await tx.execute(sql`
    with recursive up(start, id, merged_into_id) as (
      select id, id, merged_into_id from patients where id in (${uuidList(ids)})
      union
      select up.start, p.id, p.merged_into_id from patients p join up on p.id = up.merged_into_id
    )
    select start, id as current from up where merged_into_id is null
  `)) as unknown as { rows: { start: string; current: string }[] };
  return new Map(result.rows.map((row) => [row.start, row.current]));
}

/** The record in use for each of these, keyed by the ID asked about. */
export async function currentPatientsById(tx: TenantTx, ids: string[]) {
  if (ids.length === 0) return new Map<string, PatientRow>();
  const belongsTo = await currentIds(tx, ids);
  const current = new Map((await currentPatients(tx, ids)).map((row) => [row.id, row]));
  return new Map(
    ids.flatMap((id) => {
      const row = current.get(belongsTo.get(id) ?? '');
      return row ? [[id, row] as const] : [];
    }),
  );
}

/** The record and every record merged into it, however indirectly. */
export function patientGroup(tx: TenantTx, patientId: string): Promise<PatientRow[]> {
  const down = sql`(
    with recursive down(id) as (
      select id from patients where id = ${patientId}::uuid
      union
      select p.id from patients p join down on p.merged_into_id = down.id
    )
    select id from down
  )`;
  return tx
    .select()
    .from(patients)
    .where(sql`${patients.id} in ${down}`);
}

const matchingIds = async (tx: TenantTx, where: SQL | undefined, limit: number) =>
  (await tx.select({ id: patients.id }).from(patients).where(where).limit(limit)).map((r) => r.id);

/** `%` and `_` typed by a person are themselves, not wildcards. */
const literal = (text: string) => text.replace(/[\\%_]/g, '\\$&');

export type PatientSearch = { phoneDigits: string } | { nameWords: string[] };

/**
 * Records in use that match. A merged record's number or name finds the record it was merged
 * into, so a person is found however they were first written down.
 */
export async function searchPatients(tx: TenantTx, search: PatientSearch, limit: number) {
  const where =
    'phoneDigits' in search
      ? like(patients.phone, `%${literal(search.phoneDigits)}%`)
      : and(...search.nameWords.map((word) => ilike(patients.fullName, `%${literal(word)}%`)));
  // Bounded, so that two letters do not read the whole clinic.
  const found = await currentPatients(tx, await matchingIds(tx, where, limit * 5));
  return { patients: found.slice(0, limit), more: found.length > limit };
}

/** Everyone in use who has, or had on a merged record, one of these numbers. */
export async function patientsByPhone(tx: TenantTx, phones: string[]) {
  return currentPatients(tx, await matchingIds(tx, inArray(patients.phone, phones), 200));
}

/**
 * Records worth comparing for a duplicate: the same number, or born the same day. An estimated
 * date proves too little to bring in a record with another number.
 */
export async function duplicateCandidates(
  tx: TenantTx,
  person: { phones: string[]; datesOfBirth: string[] },
) {
  const where = or(
    inArray(patients.phone, person.phones),
    person.datesOfBirth.length > 0
      ? and(
          inArray(patients.dateOfBirth, person.datesOfBirth),
          eq(patients.dateOfBirthEstimated, false),
        )
      : undefined,
  );
  const ids = await matchingIds(tx, where, 500);
  if (ids.length === 0) return [];
  const rows = await tx.select().from(patients).where(inArray(patients.id, ids));
  const [current, belongsTo] = [await currentPatients(tx, ids), await currentIds(tx, ids)];
  return current.map((patient) => ({
    patient,
    // The record itself and any merged into it that matched, each worth comparing.
    records: [
      patient,
      ...rows.filter((row) => row.id !== patient.id && belongsTo.get(row.id) === patient.id),
    ],
  }));
}

/** Records merged directly into this one. */
export const mergedInto = (tx: TenantTx, patientId: string) =>
  tx
    .select()
    .from(patients)
    .where(eq(patients.mergedIntoId, patientId))
    .orderBy(asc(patients.mergedAt), asc(patients.id));

export type NewPatient = typeof patients.$inferInsert;

export async function insertPatient(tx: TenantTx, patient: NewPatient) {
  await tx.insert(patients).values(patient);
}

export async function updatePatientRow(
  tx: TenantTx,
  patientId: string,
  changes: Partial<NewPatient>,
) {
  const [row] = await tx
    .update(patients)
    .set(changes)
    .where(and(eq(patients.id, patientId), isNull(patients.mergedIntoId)))
    .returning({ id: patients.id });
  return Boolean(row);
}

/** Separates a record from the one it was merged into. */
export async function clearMerge(tx: TenantTx, patientId: string) {
  await tx
    .update(patients)
    .set({ mergedIntoId: null, mergedAt: null })
    .where(eq(patients.id, patientId));
}
