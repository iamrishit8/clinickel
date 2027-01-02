/** Between the browser's pictures and the plain pixels the checks work on. All on the device. */
import { MAX_PAGE_IMAGE } from '@clinickel/contracts';
import type { Colour } from '@clinickel/core';

/** More than a kept page needs, and no more than an old phone can hold. */
const PHOTO_SIDE = 2400;

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot draw.');
  return { canvas, context };
}

/** The photo the right way up, made smaller if it is very large. */
export async function pixelsOf(file: Blob): Promise<Colour> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const { context } = canvasOf(width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  } finally {
    bitmap.close();
  }
}

export function draw(canvas: HTMLCanvasElement, { data, width, height }: Colour) {
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(data), width), 0, 0);
}

/** As a JPEG small enough to keep: less fine first, and only then smaller. */
export function jpegOf(page: Colour): { image: string; width: number; height: number } {
  const source = canvasOf(page.width, page.height);
  draw(source.canvas, page);
  for (let scale = 1; scale > 0.2; scale *= 0.8) {
    const width = Math.max(1, Math.round(page.width * scale));
    const height = Math.max(1, Math.round(page.height * scale));
    const { canvas, context } = canvasOf(width, height);
    context.drawImage(source.canvas, 0, 0, width, height);
    for (const quality of [0.85, 0.7, 0.55]) {
      const image = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
      if (image && image.length <= MAX_PAGE_IMAGE) return { image, width, height };
    }
  }
  throw new Error('The photo could not be made small enough.');
}

export const jpegAddress = (image: string) => `data:image/jpeg;base64,${image}`;
