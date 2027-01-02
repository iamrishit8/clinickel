/** Handwriting with a stylus, kept as drawn beside the visit note. Nothing reads it. */
import { z } from 'zod';

/** The sheet's own units. A point is where it falls on the sheet, whatever the screen's size. */
export const INK_WIDTH = 1000;
export const INK_HEIGHT = 1400;
export const MAX_INK_PRESSURE = 9;

/** A longer line is kept as several. */
export const MAX_STROKE_POINTS = 1000;
/** What one sheet holds: one doctor's writing on one patient and date. */
export const MAX_SHEET_POINTS = 30_000;
export const MAX_SHEET_STROKES = 1500;
/** The largest request that saves ink. */
export const MAX_INK_BODY = 600 * 1024;

const inkStroke = z.strictObject({
  id: z.uuid(),
  /** x, y and pressure of each point, one after another. */
  points: z
    .array(z.int().min(0).max(INK_HEIGHT))
    .min(3)
    .max(MAX_STROKE_POINTS * 3)
    .refine(
      (points) =>
        points.length % 3 === 0 &&
        points.every(
          (value, index) =>
            value <=
            (index % 3 === 0 ? INK_WIDTH : index % 3 === 1 ? INK_HEIGHT : MAX_INK_PRESSURE),
        ),
      'That is not a line on the sheet.',
    ),
});
export type InkStroke = z.infer<typeof inkStroke>;

export const saveInkInput = z
  .strictObject({
    patientId: z.uuid(),
    /** The clinic's date of the visit. */
    date: z.iso.date(),
    added: z.array(inkStroke).max(MAX_SHEET_STROKES),
    /** Strokes rubbed out. They stay in the record and are no longer shown. */
    erased: z.array(z.uuid()).max(MAX_SHEET_STROKES),
  })
  .refine(
    ({ added }) =>
      added.reduce((sum, stroke) => sum + stroke.points.length / 3, 0) <= MAX_SHEET_POINTS,
    'That is more than one sheet holds.',
  );
export type SaveInk = z.infer<typeof saveInkInput>;

export interface InkSheet {
  date: string;
  doctor: string | null;
  strokes: InkStroke[];
}

export interface VisitInk {
  /** The clinic's date, on which `mine` is written. */
  today: string;
  /** This doctor's writing of today. */
  mine: InkStroke[];
  /** Every other sheet of this person, latest first. */
  earlier: InkSheet[];
}
