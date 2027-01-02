/* eslint-disable @typescript-eslint/no-non-null-assertion -- pictures made here, indexes known. */
import { describe, expect, test } from 'vitest';
import { findPage, type Corners, type Point } from './edges.ts';
import type { Colour } from './image.ts';
import { checkPage } from './quality.ts';
import { pageSize, straighten } from './straighten.ts';

const picture = (width: number, height: number, at: (x: number, y: number) => number): Colour => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = at(x, y);
      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
};

const within = (point: Point, corners: Point[]) =>
  corners.every((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x) >= 0;
  });

/** A sheet lying askew on a table. */
const SHEET: Corners = [
  { x: 130, y: 70 },
  { x: 480, y: 110 },
  { x: 450, y: 560 },
  { x: 90, y: 520 },
];
const photo = (paper: number, table: number) =>
  picture(600, 640, (x, y) => (within({ x, y }, SHEET) ? paper : table));

/** Lines of short dark marks, like writing. */
const written = (x: number, y: number) => (y % 40 < 12 && x % 14 < 5 ? 40 : 200);

/** A plain box blur, standing for a photo out of focus. */
function blurred(source: Colour, radius: number): Colour {
  const { width, height, data } = source;
  return picture(width, height, (x, y) => {
    let sum = 0;
    let count = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const i =
          (Math.min(height - 1, Math.max(0, y + dy)) * width +
            Math.min(width - 1, Math.max(0, x + dx))) *
          4;
        sum += data[i]!;
        count++;
      }
    }
    return sum / count;
  });
}

function expectCorners(found: Corners | undefined) {
  expect(found).toBeDefined();
  found!.forEach((corner, i) => {
    expect(Math.abs(corner.x * 600 - SHEET[i]!.x)).toBeLessThan(8);
    expect(Math.abs(corner.y * 640 - SHEET[i]!.y)).toBeLessThan(8);
  });
}

describe('finding the page', () => {
  test('finds a light sheet on a dark table, corners in order', () => {
    expectCorners(findPage(photo(220, 60)));
  });

  test('finds a sheet on a pale table by its edge', () => {
    // Too alike to split into dark and light.
    expectCorners(findPage(photo(225, 200)));
  });

  test('says so when there is no page to be seen', () => {
    expect(findPage(picture(600, 640, () => 128))).toBeUndefined();
    // A small bright thing is not the page.
    expect(findPage(picture(600, 640, (x, y) => (x < 80 && y < 80 ? 240 : 50)))).toBeUndefined();
  });

  test('does not take a round thing for a page', () => {
    const plate = picture(600, 600, (x, y) => (Math.hypot(x - 300, y - 300) < 250 ? 220 : 50));
    expect(findPage(plate)).toBeUndefined();
  });
});

describe('straightening', () => {
  test('makes the sheet fill the page', () => {
    const source = photo(220, 60);
    const corners = SHEET.map((p) => ({ x: p.x / 600, y: p.y / 640 })) as Corners;
    const size = pageSize(corners, source, 2000);
    expect(size.height).toBeGreaterThan(size.width);
    const page = straighten(source, corners, size);
    for (const [x, y] of [
      [2, 2],
      [size.width - 3, 2],
      [size.width - 3, size.height - 3],
      [2, size.height - 3],
    ] as const) {
      expect(page.data[(y * size.width + x) * 4]).toBe(220);
    }
  });

  test('is never longer than asked', () => {
    const size = pageSize(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      { width: 4000, height: 3000 },
      1600,
    );
    expect(size).toEqual({ width: 1600, height: 1200 });
  });
});

describe('checking the page', () => {
  const clear = picture(600, 800, written);

  test('passes a clear page', () => {
    expect(checkPage(clear)).toEqual({ sharpness: 'sharp', glare: 'none' });
  });

  test('warns of a page out of focus', () => {
    expect(checkPage(blurred(clear, 4)).sharpness).toBe('blurred');
  });

  test('warns of glare', () => {
    const shiny = picture(600, 800, (x, y) =>
      Math.hypot(x - 300, y - 400) < 60 ? 255 : written(x, y),
    );
    expect(checkPage(shiny).glare).toBe('found');
  });

  test('does not pass what it cannot judge', () => {
    expect(checkPage(picture(600, 800, () => 255))).toEqual({
      sharpness: 'unchecked',
      glare: 'unchecked',
    });
  });
});
