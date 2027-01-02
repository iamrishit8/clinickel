/* eslint-disable @typescript-eslint/no-non-null-assertion -- pixel loops: every index is worked out to lie inside the picture. */
/**
 * Whether a straightened page is likely to be readable. These are warnings, never a promise: a
 * check that cannot judge a page says `unchecked` rather than passing it.
 */
import { GLARE_RESULTS, SHARPNESS_RESULTS } from '@clinickel/contracts';
import { greyOf, largestPatch, type Colour, type Grey } from './image.ts';

export interface PageQuality {
  sharpness: (typeof SHARPNESS_RESULTS)[number];
  glare: (typeof GLARE_RESULTS)[number];
}

const ANALYSIS_SIDE = 1000;
const TILE = 32;

/** The outermost strip may still show the table, so it is not looked at. */
function inside({ data, width, height }: Grey): Grey {
  const x0 = Math.floor(width * 0.03);
  const y0 = Math.floor(height * 0.03);
  const w = width - 2 * x0;
  const h = height - 2 * y0;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const from = (y + y0) * width + x0;
    out.set(data.subarray(from, from + w), y * w);
  }
  return { data: out, width: w, height: h };
}

/**
 * In each part of the page with writing, how much of the change from ink to paper happens between
 * neighbouring pixels: most of it when in focus, little when smeared.
 */
function sharpnessOf({ data, width, height }: Grey): PageQuality['sharpness'] {
  const steps: number[] = [];
  for (let top = 0; top + TILE <= height; top += TILE) {
    for (let left = 0; left + TILE <= width; left += TILE) {
      let low = 255;
      let high = 0;
      let step = 0;
      for (let y = top; y < top + TILE; y++) {
        for (let x = left; x < left + TILE; x++) {
          const value = data[y * width + x]!;
          low = Math.min(low, value);
          high = Math.max(high, value);
          if (x + 1 < left + TILE)
            step = Math.max(step, Math.abs(data[y * width + x + 1]! - value));
          if (y + 1 < top + TILE)
            step = Math.max(step, Math.abs(data[(y + 1) * width + x]! - value));
        }
      }
      if (high - low >= 40) steps.push(step / (high - low));
    }
  }
  // Too little writing to judge by.
  if (steps.length < 4) return 'unchecked';
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length * 0.75)]! >= 0.3 ? 'sharp' : 'blurred';
}

/** A patch burnt out to white on paper that is otherwise not. */
function glareOf({ data, width }: Grey): PageQuality['glare'] {
  const middle = Uint8Array.from(data).sort()[data.length >> 1]!;
  // On a page that is white all over, a glare could not be told from the paper.
  if (middle >= 243) return 'unchecked';
  const burnt = Uint8Array.from(data, (value) => (value >= 252 ? 1 : 0));
  return largestPatch(burnt, width).size >= data.length * 0.004 ? 'found' : 'none';
}

export function checkPage(page: Colour): PageQuality {
  const grey = inside(greyOf(page, ANALYSIS_SIDE));
  return { sharpness: sharpnessOf(grey), glare: glareOf(grey) };
}
