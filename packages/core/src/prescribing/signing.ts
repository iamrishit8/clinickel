/**
 * Signing: what must have been seen before it, which version stands, and which signed medicines the
 * patient is still taking.
 */
import type {
  NotChecked,
  PrescriptionLine,
  PrescriptionSheet,
  SafetyReport,
  SafetyWarning,
} from '@clinickel/contracts';
import { describeSalts, medicineKey } from './medicine.ts';

export type { PrescriptionSheet, SafetyReport };

const warningId = ({ key, lines, medicines }: SafetyWarning) =>
  `${key}|${lines.join(',')}|${medicines.join(',')}`;
const missedId = (one: NotChecked) => `${one.what}:${'name' in one ? one.name : ''}`;

/** One entry for each thing a safety report says, to tell whether the doctor was shown it. */
export const findingsOf = ({
  warnings,
  notChecked,
}: Pick<SafetyReport, 'warnings' | 'notChecked'>) => [
  ...warnings.map(warningId),
  ...notChecked.map(missedId),
];

export interface SignedVersion {
  id: string;
  patientId: string;
  membershipId: string;
  date: string;
  version: number;
  signedAt: Date;
}

/** Which of two versions of one visit's prescription stands, however they reached this server. */
const later = (a: SignedVersion, b: SignedVersion) =>
  a.version - b.version || a.signedAt.getTime() - b.signedAt.getTime() || (a.id < b.id ? -1 : 1);

/**
 * One prescription is a doctor's, for one visit of one record. Two records of one person keep both
 * after a merge: neither was written to replace the other.
 */
export const visitKey = ({
  patientId,
  membershipId,
  date,
}: Pick<SignedVersion, 'patientId' | 'membershipId' | 'date'>) =>
  `${patientId} ${membershipId} ${date}`;

/** The version of each prescription that stands, latest visit first. */
export function currentVersions<V extends SignedVersion>(versions: readonly V[]): V[] {
  const found = new Map<string, V>();
  for (const one of versions) {
    const key = visitKey(one);
    const held = found.get(key);
    if (!held || later(one, held) > 0) found.set(key, one);
  }
  return [...found.values()].sort(
    (a, b) => b.date.localeCompare(a.date) || b.signedAt.getTime() - a.signedAt.getTime(),
  );
}

/** How long a medicine is taken to be still in use where the prescription does not end it. */
export const CONTINUED_DAYS = 180;
export const UNSTATED_DAYS = 30;

const DAYS = { days: 1, weeks: 7, months: 30 } as const;
const plus = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

export interface Prescribed {
  name: string;
  salts: string[];
  date: string;
  membershipId: string;
  until: string | null;
}

/**
 * The medicines of signed prescriptions whose course still runs on `today`. The latest prescription
 * naming a medicine speaks for it, so a shorter course replaces an earlier "continue".
 */
export function medicinesInUse(
  versions: readonly (SignedVersion & { items: readonly PrescriptionLine[] })[],
  today: string,
): Prescribed[] {
  const seen = new Set<string>();
  const inUse: Prescribed[] = [];
  for (const { items, date, membershipId } of currentVersions(versions)) {
    for (const line of items) {
      const key = medicineKey(line);
      if (seen.has(key)) continue;
      seen.add(key);
      const { duration } = line;
      const until =
        duration && duration !== 'continue'
          ? plus(date, duration.count * DAYS[duration.unit])
          : null;
      const ends = until ?? plus(date, duration === 'continue' ? CONTINUED_DAYS : UNSTATED_DAYS);
      if (today >= ends) continue;
      inUse.push({
        name: line.brand ?? describeSalts(line.salts),
        salts: line.salts.map((salt) => salt.name),
        date,
        membershipId,
        until,
      });
    }
  }
  return inUse;
}
