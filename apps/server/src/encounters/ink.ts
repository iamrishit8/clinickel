/** Putting saves of handwriting back together as sheets. */
import type { InkStroke } from '@clinickel/contracts';
import { foldInk } from '@clinickel/core';
import { inkEntriesFor, patientGroup, type InkEntryRow, type TenantTx } from '@clinickel/db';

/** Everything written for the person in `patientId` and the records merged into it. */
export async function inkRowsOf(tx: TenantTx, patientId: string) {
  const records = await patientGroup(tx, patientId);
  return inkEntriesFor(
    tx,
    records.map((record) => record.id),
  );
}

export const inkSheet = (rows: readonly InkEntryRow[]): InkStroke[] => foldInk(rows);

/** One sheet for each record, doctor and date with anything showing, latest visit first. */
export function sheetsWritten(rows: readonly InkEntryRow[]) {
  const sheets = new Map<string, InkEntryRow[]>();
  for (const row of rows) {
    const key = `${row.date} ${row.membershipId} ${row.patientId}`;
    sheets.set(key, [...(sheets.get(key) ?? []), row]);
  }
  return [...sheets.values()]
    .flatMap((of) => {
      const [first] = of;
      const strokes = inkSheet(of);
      if (!first || strokes.length === 0) return [];
      return [{ date: first.date, membershipId: first.membershipId, strokes }];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
