/**
 * Rules of handwriting. Strokes are only ever added or rubbed out, each with its own name, so
 * writing done in two places is put together without either being lost.
 */
import {
  MAX_SHEET_POINTS,
  MAX_SHEET_STROKES,
  MAX_STROKE_POINTS,
  type InkStroke,
} from '@clinickel/contracts';

export type { InkStroke };

/** One save, as it is kept. */
export interface InkEntry {
  added: readonly InkStroke[];
  erased: readonly string[];
}

/** What stands after all the saves, oldest first. A stroke rubbed out anywhere stays out. */
export function foldInk(entries: readonly InkEntry[]): InkStroke[] {
  const erased = new Set(entries.flatMap((entry) => entry.erased));
  const strokes = new Map<string, InkStroke>();
  for (const entry of entries) {
    for (const stroke of entry.added) {
      if (!erased.has(stroke.id) && !strokes.has(stroke.id)) strokes.set(stroke.id, stroke);
    }
  }
  return [...strokes.values()];
}

const idsOf = (strokes: readonly InkStroke[]) => new Set(strokes.map((stroke) => stroke.id));

/** What turns `seen` into `now`. */
export function inkChanges(seen: readonly InkStroke[], now: readonly InkStroke[]) {
  const before = idsOf(seen);
  const after = idsOf(now);
  return {
    added: now.filter((stroke) => !before.has(stroke.id)),
    erased: seen.filter((stroke) => !after.has(stroke.id)).map((stroke) => stroke.id),
  };
}

export function sameInk(a: readonly InkStroke[], b: readonly InkStroke[]) {
  const { added, erased } = inkChanges(a, b);
  return added.length === 0 && erased.length === 0;
}

/** What was drawn and rubbed out here since `base`, done to what is saved now. */
export function rebaseInk(
  base: readonly InkStroke[],
  text: readonly InkStroke[],
  saved: readonly InkStroke[],
): InkStroke[] {
  const { added, erased } = inkChanges(base, text);
  return foldInk([
    { added: saved, erased },
    { added, erased: [] },
  ]);
}

export const pointsIn = (strokes: readonly InkStroke[]) =>
  strokes.reduce((sum, stroke) => sum + stroke.points.length / 3, 0);

/** How many more points the sheet takes, with a few spare for where a long line is cut. */
export const inkRoom = (strokes: readonly InkStroke[]) =>
  strokes.length > MAX_SHEET_STROKES - 4
    ? 0
    : Math.max(0, MAX_SHEET_POINTS - pointsIn(strokes) - 4);

/**
 * Whether the hub keeps a sheet this large. Writing from two places may together pass what one
 * device allows, and is still kept.
 */
export const inkKept = (strokes: readonly InkStroke[]) =>
  strokes.length <= 2 * MAX_SHEET_STROKES && pointsIn(strokes) <= 2 * MAX_SHEET_POINTS;

/** A drawn line cut to lengths a stroke may have. Each piece starts where the last ended. */
export function cutStroke(points: readonly number[]): number[][] {
  const length = MAX_STROKE_POINTS * 3;
  const pieces = [points.slice(0, length)];
  for (let from = length - 3; from + 3 < points.length; from += length - 3) {
    pieces.push(points.slice(from, from + length));
  }
  return pieces;
}

/** Whether any part of the stroke passes within `radius` of the point. */
export function strokeTouches({ points }: InkStroke, x: number, y: number, radius: number) {
  for (let index = 0; index < points.length; index += 3) {
    const [ax = 0, ay = 0] = points.slice(index, index + 2);
    // The last point is a line of no length.
    const [bx = ax, by = ay] = points.slice(index + 3, index + 5);
    const dx = bx - ax;
    const dy = by - ay;
    const length = dx * dx + dy * dy;
    const along = length && Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length));
    if (Math.hypot(x - ax - along * dx, y - ay - along * dy) <= radius) return true;
  }
  return false;
}
