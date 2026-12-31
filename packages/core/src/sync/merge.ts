/**
 * What happens when a hub and the cloud changed things while they could not talk (PLAN 2.2).
 * Both sides apply these, so each rule must give the same answer whichever side runs it.
 */
import { periodProblems, type OpeningPeriod } from '../identity/hours.ts';

export type FieldRecord = Record<string, unknown>;

export interface Version {
  /** `field_times` holds when each field was last changed, in microseconds. */
  data: FieldRecord;
  /** When the record as a whole last changed. Decides only between fields with no time. */
  changedAt: string;
}

const sorted = (_key: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;

const text = (value: unknown) => JSON.stringify(value, sorted);

/** The same value, whatever order its keys are in. */
export const sameValue = (a: unknown, b: unknown) => text(a) === text(b);

const timesOf = ({ data }: Version) => (data['field_times'] ?? {}) as Record<string, number>;

/**
 * One record from two versions of it: each field from the version that changed it later. Fields
 * named in `together` mean nothing apart, so they are taken from one version as a set.
 * `updated_at` must be written the same way in both.
 */
export function mergeFields(
  here: Version,
  there: Version,
  together: readonly (readonly string[])[],
): FieldRecord {
  const [mine, theirs] = [timesOf(here), timesOf(there)];
  const merged: FieldRecord = { ...here.data };
  const times: Record<string, number> = { ...mine };
  for (const [field, at] of Object.entries(theirs)) times[field] = Math.max(at, times[field] ?? 0);

  for (const field of Object.keys(there.data)) {
    if (field === 'field_times' || field === 'updated_at') continue;
    const set = together.find((group) => group.includes(field)) ?? [field];
    const latest = (of: Record<string, number>) => Math.max(...set.map((one) => of[one] ?? 0));
    const values = ({ data }: Version) => text(set.map((one) => data[one]));
    const later =
      latest(theirs) - latest(mine) ||
      Date.parse(there.changedAt) - Date.parse(here.changedAt) ||
      (values(there) > values(here) ? 1 : -1);
    if (later > 0) merged[field] = there.data[field];
  }
  merged['field_times'] = times;
  const [a, b] = [String(here.data['updated_at']), String(there.data['updated_at'])];
  merged['updated_at'] = a > b ? a : b;
  return merged;
}

export interface MergeLink {
  id: string;
  into: string;
  at: string;
}

/**
 * Merges made apart can point at each other, which would hide every record in the ring. These
 * are the records to separate: in each ring the earliest merge, so that the latest ones stand.
 */
export function mergeLoopBreaks(links: readonly MergeLink[]): string[] {
  const byId = new Map(links.map((link) => [link.id, link]));
  const breaks: string[] = [];
  const earlier = (a: MergeLink, b: MergeLink) =>
    Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : 1);
  for (const start of [...byId.keys()].sort()) {
    const path: MergeLink[] = [];
    for (let link = byId.get(start); link; link = byId.get(link.into)) {
      const seen = path.indexOf(link);
      if (seen >= 0) {
        const [first] = path.slice(seen).sort(earlier);
        if (first) {
          byId.delete(first.id);
          breaks.push(first.id);
        }
        break;
      }
      path.push(link);
    }
  }
  return breaks;
}

export interface DatedPeriod extends OpeningPeriod {
  branchId: string;
  changedAt: string;
}

/**
 * Hours set on two sides can overlap. Of two periods that do, the one set later stays. Periods
 * that do not overlap all stay.
 */
export function overlappingPeriods<Period extends DatedPeriod>(
  periods: readonly Period[],
): Period[] {
  const latestFirst = [...periods].sort(
    (a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt) || a.opens.localeCompare(b.opens),
  );
  const kept: Period[] = [];
  return latestFirst.filter((period) => {
    const others = kept.filter((one) => one.branchId === period.branchId);
    const clashes = periodProblems([...others, period]).get(others.length) === 'overlap';
    if (!clashes) kept.push(period);
    return clashes;
  });
}
