/** The arithmetic behind the charts, kept apart from the drawing so it can be tested. */

/** A missing reading. It is left out of the drawing, never treated as zero or filled in. */
export type Reading = number | null;

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

/** Clean tick values (steps of 1, 2 or 5) that enclose every reading. */
export function niceScale(
  values: readonly Reading[],
  { includeZero = false, count = 4 }: { includeZero?: boolean; count?: number } = {},
): Scale {
  const known = values.filter((value): value is number => value !== null);
  if (includeZero || known.length === 0) known.push(0);
  let low = Math.min(...known);
  let high = Math.max(...known);
  if (low === high) {
    // One distinct value still needs a range to sit in.
    const room = Math.abs(low) / 10 || 1;
    high += room;
    if (!includeZero || low !== 0) low -= room;
  }
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = power * ([1, 2, 5].find((factor) => factor * power >= raw) ?? 10);
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  // Rounding removes the tail that binary fractions leave (0.30000000000000004).
  const ticks = Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
  return { min: ticks[0] ?? 0, max: ticks.at(-1) ?? 1, ticks };
}

/** Joins neighbouring readings. A missing one breaks the line. */
export function linePath(points: readonly ({ x: number; y: number } | null)[]): string {
  let drawing = false;
  const parts: string[] = [];
  for (const point of points) {
    if (point) parts.push(`${drawing ? 'L' : 'M'}${point.x} ${point.y}`);
    drawing = point !== null;
  }
  return parts.join(' ');
}

/** A column with rounded corners at its far end only, square where it meets the baseline. */
export function barPath(x: number, width: number, baseline: number, end: number): string {
  const up = end <= baseline ? 1 : -1;
  const r = Math.min(4, width / 2, Math.abs(baseline - end));
  return [
    `M${x} ${baseline}`,
    `V${end + up * r}`,
    `Q${x} ${end} ${x + r} ${end}`,
    `H${x + width - r}`,
    `Q${x + width} ${end} ${x + width} ${end + up * r}`,
    `V${baseline}Z`,
  ].join(' ');
}

/** Every how many x labels to print so that none overlap. */
export function labelStride(count: number, width: number, labelWidth: number): number {
  return Math.max(1, Math.ceil((count * labelWidth) / Math.max(width, 1)));
}

/** Moves labels apart until each is at least `gap` from the next, keeping their order. */
export function spreadLabels(ys: readonly number[], gap: number): number[] {
  const order = ys.map((_, index) => index).sort((a, b) => (ys[a] ?? 0) - (ys[b] ?? 0));
  const placed = [...ys];
  let floor = -Infinity;
  for (const index of order) {
    floor = Math.max(ys[index] ?? 0, floor + gap);
    placed[index] = floor;
  }
  return placed;
}
