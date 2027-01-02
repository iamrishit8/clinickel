import { MAX_STROKE_POINTS, saveInkInput, type InkStroke } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { newId } from '../ids.ts';
import { cutStroke, foldInk, inkChanges, rebaseInk, sameInk, strokeTouches } from './ink.ts';

const stroke = (id: string, points = [10, 10, 5]): InkStroke => ({ id, points });
const [a, b, c, d] = [stroke('a'), stroke('b'), stroke('c'), stroke('d')];

describe('handwriting', () => {
  it('stands as added, once each, without what was rubbed out anywhere', () => {
    const entries = [
      { added: [a, b], erased: [] },
      { added: [b, c], erased: ['a'] },
      // Sent late by a device that never heard it was rubbed out.
      { added: [a], erased: [] },
    ];
    expect(foldInk(entries)).toEqual([b, c]);
  });

  it('sends only what was drawn and rubbed out', () => {
    expect(inkChanges([a, b], [b, c])).toEqual({ added: [c], erased: ['a'] });
    expect(sameInk([a, b], [b, a])).toBe(true);
    expect(sameInk([a], [])).toBe(false);
  });

  it('puts what was done here onto what was saved elsewhere', () => {
    // Here: a rubbed out, c drawn. Elsewhere: b rubbed out, d drawn.
    expect(rebaseInk([a, b], [b, c], [a, d])).toEqual([d, c]);
  });

  it('cuts a long line into pieces that meet', () => {
    const points = Array.from({ length: (MAX_STROKE_POINTS * 2 + 5) * 3 }, (_, i) => i % 9);
    const pieces = cutStroke(points);
    expect(pieces).toHaveLength(3);
    expect(pieces.every((piece) => piece.length <= MAX_STROKE_POINTS * 3)).toBe(true);
    expect(pieces[1]?.slice(0, 3)).toEqual(pieces[0]?.slice(-3));
    expect(pieces.flatMap((piece, i) => (i ? piece.slice(3) : piece))).toEqual(points);
    expect(cutStroke([1, 2, 3])).toEqual([[1, 2, 3]]);
  });

  it('is touched along the whole line, not only at its points', () => {
    const line = stroke('l', [0, 0, 5, 100, 0, 5]);
    expect(strokeTouches(line, 50, 8, 10)).toBe(true);
    expect(strokeTouches(line, 50, 12, 10)).toBe(false);
    expect(strokeTouches(line, 120, 0, 10)).toBe(false);
    expect(strokeTouches(a, 12, 10, 3)).toBe(true);
  });

  it('is refused off the sheet', () => {
    const save = (points: number[]) =>
      saveInkInput.safeParse({
        patientId: newId(),
        date: '2027-01-02',
        added: [{ id: newId(), points }],
        erased: [],
      }).success;
    expect(save([1000, 1400, 9])).toBe(true);
    for (const points of [
      [1001, 0, 1],
      [0, 1401, 1],
      [0, 0, 10],
      [0, 0],
      [0, 0, 1, 2],
    ]) {
      expect(save(points)).toBe(false);
    }
  });
});
