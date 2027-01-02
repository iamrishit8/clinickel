/** Clinical summary entries, which can only be added and read, and visit notes. */
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { clinicalEntries, inkEntries, paperPages, visitNotes } from './schema/index.ts';

export type ClinicalEntryRow = typeof clinicalEntries.$inferSelect;
export type InkEntryRow = typeof inkEntries.$inferSelect;
export type VisitNoteRow = typeof visitNotes.$inferSelect;

/** Pass every record of the person (`patientGroup`). Oldest first. */
export const clinicalEntriesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(clinicalEntries)
    .where(inArray(clinicalEntries.patientId, patientIds))
    .orderBy(asc(clinicalEntries.createdAt), asc(clinicalEntries.id));

export async function findClinicalEntry(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(clinicalEntries).where(eq(clinicalEntries.id, id));
  return row;
}

export async function insertClinicalEntry(
  tx: TenantTx,
  entry: typeof clinicalEntries.$inferInsert,
) {
  await tx.insert(clinicalEntries).values(entry);
}

/** Every section of every note of the person (`patientGroup`), latest visit first. */
export const visitNotesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(visitNotes)
    .where(inArray(visitNotes.patientId, patientIds))
    .orderBy(desc(visitNotes.date), asc(visitNotes.createdAt), asc(visitNotes.id));

export async function saveNoteSection(tx: TenantTx, row: typeof visitNotes.$inferInsert) {
  await tx
    .insert(visitNotes)
    .values(row)
    .onConflictDoUpdate({
      target: [
        visitNotes.clinicId,
        visitNotes.patientId,
        visitNotes.membershipId,
        visitNotes.date,
        visitNotes.section,
      ],
      set: { text: row.text, updatedAt: new Date() },
    });
}

/** Every save of handwriting for the person (`patientGroup`), oldest first. */
export const inkEntriesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(inkEntries)
    .where(inArray(inkEntries.patientId, patientIds))
    .orderBy(asc(inkEntries.createdAt), asc(inkEntries.id));

export async function insertInkEntry(tx: TenantTx, entry: typeof inkEntries.$inferInsert) {
  await tx.insert(inkEntries).values(entry);
}

export type PaperPageRow = typeof paperPages.$inferSelect;

/** Without their pictures, which are large and asked for one at a time. Latest first. */
export const paperPagesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select({
      id: paperPages.id,
      membershipId: paperPages.membershipId,
      date: paperPages.date,
      width: paperPages.width,
      height: paperPages.height,
      sharpness: paperPages.sharpness,
      glare: paperPages.glare,
    })
    .from(paperPages)
    .where(inArray(paperPages.patientId, patientIds))
    .orderBy(desc(paperPages.date), desc(paperPages.createdAt), desc(paperPages.id));

export async function findPaperPage(tx: TenantTx, id: string): Promise<PaperPageRow | undefined> {
  const [page] = await tx.select().from(paperPages).where(eq(paperPages.id, id));
  return page;
}

export async function insertPaperPage(tx: TenantTx, page: typeof paperPages.$inferInsert) {
  await tx.insert(paperPages).values(page);
}
