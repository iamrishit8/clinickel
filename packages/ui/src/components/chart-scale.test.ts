import { describe, expect, it } from 'vitest';
import { barPath, labelStride, linePath, niceScale, spreadLabels } from './chart-scale.ts';

describe('niceScale', () => {
  it('encloses the readings in clean steps', () => {
    expect(niceScale([118, 142, 131]).ticks).toEqual([110, 120, 130, 140, 150]);
    expect(niceScale([0.1, 0.3]).ticks).toEqual([0.1, 0.15, 0.2, 0.25, 0.3]);
  });

  it('starts at zero when asked, which bars need', () => {
    expect(niceScale([37, 80], { includeZero: true }).min).toBe(0);
  });

  it('gives a single value, all zeros or nothing a usable range', () => {
    for (const values of [[98], [0, 0], [], [null]]) {
      const { min, max } = niceScale(values, { includeZero: values.length !== 1 });
      expect(max).toBeGreaterThan(min);
    }
  });

  it('ignores missing readings instead of reading them as zero', () => {
    expect(niceScale([120, null, 130]).min).toBe(120);
  });
});

it('breaks a line at a missing reading', () => {
  const point = (x: number) => ({ x, y: 1 });
  expect(linePath([point(0), point(1), null, point(3)])).toBe('M0 1 L1 1 M3 1');
});

it('draws a zero-height bar without overshooting the baseline', () => {
  expect(barPath(0, 10, 100, 100)).toContain('V100');
});

it('thins x labels that would collide', () => {
  expect(labelStride(12, 300, 50)).toBe(2);
  expect(labelStride(3, 300, 50)).toBe(1);
});

describe('labels at the ends of curves', () => {
  it('are moved apart, keeping their order', () => {
    expect(spreadLabels([20, 50, 15], 10)).toEqual([25, 50, 15]);
  });
});
