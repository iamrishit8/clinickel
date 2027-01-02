/* eslint-disable @typescript-eslint/no-non-null-assertion -- pixel loops: every index is worked out to lie inside the picture. */
/** Pictures as plain numbers, so that the checks run anywhere and need no library. */

/** One brightness (0 to 255) for each pixel, row by row. */
export interface Grey {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Four bytes a pixel, as a canvas gives them. */
export interface Colour {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** No larger than `side` either way, each pixel the average of those it stands for. */
export function greyOf({ data, width, height }: Colour, side: number): Grey {
  const scale = Math.min(1, side / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const sums = new Float64Array(w * h);
  const counts = new Uint32Array(w * h);
  for (let y = 0; y < height; y++) {
    const row = Math.min(h - 1, Math.floor((y * h) / height)) * w;
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const to = row + Math.min(w - 1, Math.floor((x * w) / width));
      sums[to]! += 0.299 * data[at]! + 0.587 * data[at + 1]! + 0.114 * data[at + 2]!;
      counts[to]!++;
    }
  }
  const grey = new Uint8Array(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = Math.round(sums[i]! / counts[i]!);
  return { data: grey, width: w, height: h };
}

/** The connected patch with the most pixels set in `mask`, as a mask of its own. */
export function largestPatch(mask: Uint8Array, width: number): { patch: Uint8Array; size: number } {
  const seen = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  let best = { from: 0, size: 0 };
  const walk = (from: number, into: Uint8Array) => {
    let head = 0;
    let tail = 0;
    const visit = (i: number) => {
      if (mask[i] && !into[i]) {
        into[i] = 1;
        queue[tail++] = i;
      }
    };
    visit(from);
    while (head < tail) {
      const i = queue[head++]!;
      const x = i % width;
      if (x > 0) visit(i - 1);
      if (x < width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i + width < mask.length) visit(i + width);
    }
    return tail;
  };
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    const size = walk(i, seen);
    if (size > best.size) best = { from: i, size };
  }
  const patch = new Uint8Array(mask.length);
  if (best.size) walk(best.from, patch);
  return { patch, size: best.size };
}
