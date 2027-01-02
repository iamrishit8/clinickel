/** What doctors record about patients: the summary's lists and visit notes. */
import {
  type InkStroke,
  type PageReview,
  type PaperDraft,
  CLINICAL_KINDS,
  EDGE_RESULTS,
  END_REASONS,
  GLARE_RESULTS,
  NOTE_SECTIONS,
  READING_FAILURES,
  REVIEW_OUTCOMES,
  SHARPNESS_RESULTS,
} from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { patients } from './people.ts';
import { oneOf } from './sql.ts';

/** A ledger: an entry is ended by adding another that names it, never by changing it. */
export const clinicalEntries = pgTable(
  'clinical_entries',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    kind: text('kind', { enum: CLINICAL_KINDS }).notNull(),
    name: text('name'),
    note: text('note'),
    endsId: uuid('ends_id'),
    endedReason: text('ended_reason', { enum: END_REASONS }),
    recordedBy: uuid('recorded_by').notNull(),
  },
  (table) => [
    unique('clinical_entries_clinic_id_id').on(table.clinicId, table.id),
    foreignKey({
      name: 'clinical_entries_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'clinical_entries_ends',
      columns: [table.clinicId, table.endsId],
      foreignColumns: [table.clinicId, table.id],
    }),
    index('clinical_entries_patient_id').on(table.clinicId, table.patientId),
    check('clinical_entries_kind', sql`${table.kind} in (${oneOf(CLINICAL_KINDS)})`),
    check('clinical_entries_reason', sql`${table.endedReason} in (${oneOf(END_REASONS)})`),
    check(
      'clinical_entries_ending',
      sql`(${table.endsId} is null) = (${table.endedReason} is null)`,
    ),
    check(
      'clinical_entries_named',
      sql`(${table.kind} = 'no_known_allergies') = (${table.name} is null)`,
    ),
  ],
);

/**
 * One section of what a doctor wrote about a visit. A row a section, named by what it is about,
 * so that two servers writing apart meet in one row and other sections are untouched.
 */
export const visitNotes = pgTable(
  'visit_notes',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    /** The doctor who wrote it. Each writes their own. */
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    section: text('section', { enum: NOTE_SECTIONS }).notNull(),
    text: text('text').notNull(),
  },
  (table) => [
    unique('visit_notes_one').on(
      table.clinicId,
      table.patientId,
      table.membershipId,
      table.date,
      table.section,
    ),
    foreignKey({
      name: 'visit_notes_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    check('visit_notes_section', sql`${table.section} in (${oneOf(NOTE_SECTIONS)})`),
  ],
);

/**
 * A ledger of handwriting: each save adds the strokes drawn and names those rubbed out. Nothing
 * drawn is ever changed or removed.
 */
export const inkEntries = pgTable(
  'ink_entries',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    /** The doctor who wrote it. */
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    added: jsonb('added').$type<InkStroke[]>().notNull(),
    erased: jsonb('erased').$type<string[]>().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'ink_entries_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    index('ink_entries_patient_id').on(table.clinicId, table.patientId),
  ],
);

/**
 * Photos of paper, straightened, with what the device's checks said of them. Only ever added: it is
 * the source that a record made from it can be compared with.
 */
export const paperPages = pgTable(
  'paper_pages',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    /** The doctor who photographed it. */
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    /** A JPEG as base64 text, so that it travels between hub and cloud as it is. */
    image: text('image').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    edges: text('edges', { enum: EDGE_RESULTS }).notNull(),
    sharpness: text('sharpness', { enum: SHARPNESS_RESULTS }).notNull(),
    glare: text('glare', { enum: GLARE_RESULTS }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'paper_pages_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    unique('paper_pages_clinic_id').on(table.clinicId, table.id),
    index('paper_pages_patient_id').on(table.clinicId, table.patientId),
    check('paper_pages_edges', sql`${table.edges} in (${oneOf(EDGE_RESULTS)})`),
    check('paper_pages_sharpness', sql`${table.sharpness} in (${oneOf(SHARPNESS_RESULTS)})`),
    check('paper_pages_glare', sql`${table.glare} in (${oneOf(GLARE_RESULTS)})`),
  ],
);

/**
 * What a doctor did with a page: took it into the visit, with what they made of each field, or set
 * it aside. Only ever added; what was made of a draft is what later readings can learn from.
 */
export const paperReviews = pgTable(
  'paper_reviews',
  {
    ...tenantColumns(),
    pageId: uuid('page_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    outcome: text('outcome', { enum: REVIEW_OUTCOMES }).notNull(),
    review: jsonb('review').$type<PageReview>(),
  },
  (table) => [
    foreignKey({
      name: 'paper_reviews_page',
      columns: [table.clinicId, table.pageId],
      foreignColumns: [paperPages.clinicId, paperPages.id],
    }),
    index('paper_reviews_page_id').on(table.clinicId, table.pageId),
    check('paper_reviews_outcome', sql`${table.outcome} in (${oneOf(REVIEW_OUTCOMES)})`),
    check('paper_reviews_used', sql`(${table.outcome} = 'used') = (${table.review} is not null)`),
  ],
);

/** A doctor asking for a page to be read. Only ever added. */
export const paperReadingRequests = pgTable(
  'paper_reading_requests',
  {
    ...tenantColumns(),
    pageId: uuid('page_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'paper_reading_requests_page',
      columns: [table.clinicId, table.pageId],
      foreignColumns: [paperPages.clinicId, paperPages.id],
    }),
    unique('paper_reading_requests_clinic_id').on(table.clinicId, table.id),
    index('paper_reading_requests_page_id').on(table.clinicId, table.pageId),
  ],
);

/**
 * What came of a request: a draft, or why there is none. Only ever added, so that a draft can
 * later be compared with what the doctor made of it.
 */
export const paperReadings = pgTable(
  'paper_readings',
  {
    ...tenantColumns(),
    requestId: uuid('request_id').notNull(),
    model: text('model'),
    demonstration: boolean('demonstration').notNull().default(false),
    draft: jsonb('draft').$type<PaperDraft>(),
    failure: text('failure', { enum: READING_FAILURES }),
  },
  (table) => [
    foreignKey({
      name: 'paper_readings_request',
      columns: [table.clinicId, table.requestId],
      foreignColumns: [paperReadingRequests.clinicId, paperReadingRequests.id],
    }),
    index('paper_readings_request_id').on(table.clinicId, table.requestId),
    check('paper_readings_outcome', sql`(${table.draft} is null) <> (${table.failure} is null)`),
    check('paper_readings_failure', sql`${table.failure} in (${oneOf(READING_FAILURES)})`),
  ],
);
