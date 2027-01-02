/* eslint-disable @typescript-eslint/no-non-null-assertion -- pixel loops: every index is worked out to lie inside the picture. */
/** Turning a photo of a sheet taken at an angle into the sheet seen straight on. */
import type { Corners } from './edges.ts';
import type { Colour } from './image.ts';

/** The size of the straightened page: as long as its longer sides in the photo, up to `side`. */
export function pageSize(
  corners: Corners,
  picture: { width: number; height: number },
  side: number,
) {
  const [tl, tr, br, bl] = corners;
  const length = (a: typeof tl, b: typeof tl) =>
    Math.hypot((a.x - b.x) * picture.width, (a.y - b.y) * picture.height);
  const width = Math.max(length(tl, tr), length(bl, br));
  const height = Math.max(length(tl, bl), length(tr, br));
  const scale = Math.min(1, side / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function straighten(
  picture: Colour,
  corners: Corners,
  size: { width: number; height: number },
): Colour {
  const [p0, p1, p2, p3] = corners.map((corner) => ({
    x: corner.x * picture.width,
    y: corner.y * picture.height,
  })) as Corners;
  // The projection taking a unit square onto the four corners (Heckbert, 1989).
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  const below = dx1 * dy2 - dx2 * dy1 || 1;
  const g = (dx3 * dy2 - dx2 * dy3) / below;
  const h = (dx1 * dy3 - dx3 * dy1) / below;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;

  const data = new Uint8ClampedArray(size.width * size.height * 4);
  const maxX = picture.width - 1;
  const maxY = picture.height - 1;
  for (let y = 0; y < size.height; y++) {
    const v = (y + 0.5) / size.height;
    for (let x = 0; x < size.width; x++) {
      const u = (x + 0.5) / size.width;
      const w = g * u + h * v + 1;
      const fromX = Math.min(maxX, Math.max(0, (a * u + b * v + p0.x) / w - 0.5));
      const fromY = Math.min(maxY, Math.max(0, (d * u + e * v + p0.y) / w - 0.5));
      const left = Math.floor(fromX);
      const top = Math.floor(fromY);
      const across = fromX - left;
      const down = fromY - top;
      const i = (top * picture.width + left) * 4;
      const right = left < maxX ? 4 : 0;
      const next = top < maxY ? picture.width * 4 : 0;
      const to = (y * size.width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const upper =
          picture.data[i + channel]! * (1 - across) + picture.data[i + right + channel]! * across;
        const lower =
          picture.data[i + next + channel]! * (1 - across) +
          picture.data[i + next + right + channel]! * across;
        data[to + channel] = upper * (1 - down) + lower * down;
      }
      data[to + 3] = 255;
    }
  }
  return { data, ...size };
}
