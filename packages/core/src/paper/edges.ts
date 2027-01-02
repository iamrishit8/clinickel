/* eslint-disable @typescript-eslint/no-non-null-assertion -- pixel loops: every index is worked out to lie inside the picture. */
/**
 * Finding the sheet of paper in a photo. Two ways are tried: the paper as the brighter part of the
 * picture, then as the part shut in by a visible edge, for a pale table. Neither is certain, so the
 * screen always lets the corners be moved.
 */
import { greyOf, largestPatch, type Colour, type Grey } from './image.ts';

/** A place in the picture, as fractions of its width and height. */
export interface Point {
  x: number;
  y: number;
}

/** Top left, top right, bottom right, bottom left. */
export type Corners = [Point, Point, Point, Point];

export const WHOLE_PICTURE: Corners = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

const ANALYSIS_SIDE = 400;

/** Three by three average, which takes out the grain of a dim photo. */
function smooth({ data, width, height }: Grey): Grey {
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = Math.min(height - 1, Math.max(0, y + dy)) * width;
        for (let dx = -1; dx <= 1; dx++)
          sum += data[row + Math.min(width - 1, Math.max(0, x + dx))]!;
      }
      out[y * width + x] = Math.round(sum / 9);
    }
  }
  return { data: out, width, height };
}

/** Otsu's split into dark and light, or nothing when the two are too alike to tell apart. */
function split({ data }: Grey): number | undefined {
  const counts = new Array<number>(256).fill(0);
  let total = 0;
  for (const value of data) {
    counts[value]!++;
    total += value;
  }
  let below = 0;
  let belowSum = 0;
  let best = { at: 0, score: 0, gap: 0 };
  for (let at = 0; at < 255; at++) {
    below += counts[at]!;
    belowSum += at * counts[at]!;
    const above = data.length - below;
    if (!below || !above) continue;
    const gap = (total - belowSum) / above - belowSum / below;
    const score = below * above * gap * gap;
    if (score > best.score) best = { at, score, gap };
  }
  return best.gap >= 35 ? best.at : undefined;
}

function brightPart(grey: Grey): Uint8Array | undefined {
  const threshold = split(grey);
  if (threshold === undefined) return undefined;
  return Uint8Array.from(grey.data, (value) => (value > threshold ? 1 : 0));
}

/** What cannot be reached from the border of the photo without crossing an edge. */
function enclosedPart({ data, width, height }: Grey): Uint8Array {
  const open = new Uint8Array(data.length).fill(1);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const across = data[i + 1]! - data[i - 1]!;
      const down = data[i + width]! - data[i - width]!;
      // The edge is made two pixels thick, so that nothing slips through a slant.
      if (Math.abs(across) + Math.abs(down) > 14) open[i] = open[i + 1] = open[i + width] = 0;
    }
  }
  const outside = new Uint8Array(data.length);
  const queue: number[] = [];
  const visit = (i: number) => {
    if (open[i] && !outside[i]) {
      outside[i] = 1;
      queue.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i + width < data.length) visit(i + width);
  }
  return Uint8Array.from(outside, (value) => (value ? 0 : 1));
}

const turn = (o: Point, a: Point, b: Point) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function area(points: readonly Point[]) {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/** The smallest convex outline, in order round it (Andrew's chain). */
function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const point of list) {
      while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, point) <= 0) out.pop();
      out.push(point);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Drops the points that add least, then tries every four of those left for the largest. */
function largestFour(outline: Point[]): Point[] | undefined {
  const points = [...outline];
  while (points.length > 24) {
    let least = { at: 0, size: Infinity };
    points.forEach((point, i) => {
      const size = area([points.at(i - 1)!, point, points[(i + 1) % points.length]!]);
      if (size < least.size) least = { at: i, size };
    });
    points.splice(least.at, 1);
  }
  let best: { four: Point[]; size: number } | undefined;
  const n = points.length;
  for (let a = 0; a < n - 3; a++)
    for (let b = a + 1; b < n - 2; b++)
      for (let c = b + 1; c < n - 1; c++)
        for (let d = c + 1; d < n; d++) {
          const four = [points[a]!, points[b]!, points[c]!, points[d]!];
          const size = area(four);
          if (!best || size > best.size) best = { four, size };
        }
  return best?.four;
}

function cornersOf(mask: Uint8Array, width: number, height: number): Corners | undefined {
  const { patch, size } = largestPatch(mask, width);
  // The two ends of each row are enough to outline it.
  const ends: Point[] = [];
  for (let y = 0; y < height; y++) {
    const row = patch.subarray(y * width, (y + 1) * width);
    const first = row.indexOf(1);
    if (first < 0) continue;
    const last = row.lastIndexOf(1);
    ends.push(
      { x: first, y },
      { x: last + 1, y },
      { x: first, y: y + 1 },
      { x: last + 1, y: y + 1 },
    );
  }
  const outline = hull(ends);
  const four = largestFour(outline);
  if (!four) return undefined;
  const covered = area(four);
  const share = covered / (width * height);
  // Too small to be the page, the whole photo, not four-sided, or mostly holes.
  if (share < 0.2 || share > 0.97 || area(outline) > covered * 1.12 || size < covered * 0.7) {
    return undefined;
  }
  const middle = {
    x: four.reduce((sum, p) => sum + p.x, 0) / 4,
    y: four.reduce((sum, p) => sum + p.y, 0) / 4,
  };
  const round = [...four].sort(
    (a, b) =>
      Math.atan2(a.y - middle.y, a.x - middle.x) - Math.atan2(b.y - middle.y, b.x - middle.x),
  );
  const start = round.reduce(
    (best, p, i) => (p.x + p.y < round[best]!.x + round[best]!.y ? i : best),
    0,
  );
  return [0, 1, 2, 3].map((i) => {
    const point = round[(start + i) % 4]!;
    return { x: point.x / width, y: point.y / height };
  }) as Corners;
}

export function findPage(picture: Colour): Corners | undefined {
  const grey = smooth(greyOf(picture, ANALYSIS_SIDE));
  const { width, height } = grey;
  const bright = brightPart(grey);
  return (
    (bright && cornersOf(bright, width, height)) ?? cornersOf(enclosedPart(grey), width, height)
  );
}
