import * as scanner from 'jsqr';
import { describe, expect, it } from 'vitest';
import { qrModules } from './qr.ts';

/** Draws the squares as a camera would see them, with the white margin. */
function picture(modules: boolean[][], scale = 4) {
  const side = (modules.length + 8) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      if (!modules[Math.floor(y / scale) - 4]?.[Math.floor(x / scale) - 4]) continue;
      pixels.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
    }
  }
  return { pixels, side };
}

describe('qrModules', () => {
  it('can be read back by a scanner', () => {
    const address = 'http://192.168.100.200:3000/#/connect';
    const { pixels, side } = picture(qrModules(address));

    // A bundle whose types and runtime disagree about its default export.
    const read = scanner.default as unknown as
      typeof scanner.default | { default: typeof scanner.default };
    const jsQR = 'default' in read ? read.default : read;

    expect(jsQR(pixels, side, side)?.data).toBe(address);
  });
});
