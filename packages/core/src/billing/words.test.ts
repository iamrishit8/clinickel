import { describe, expect, it } from 'vitest';
import { amountInWords } from './words.ts';

describe('amountInWords', () => {
  it.each([
    [0, 'Rupees zero only'],
    [50, 'Rupees zero and fifty paise only'],
    [1_900, 'Rupees nineteen only'],
    [10_000, 'Rupees one hundred only'],
    [123_405, 'Rupees one thousand two hundred thirty-four and five paise only'],
    [10_000_000, 'Rupees one lakh only'],
    [1_000_000_000, 'Rupees one crore only'],
    [123_456_700, 'Rupees twelve lakh thirty-four thousand five hundred sixty-seven only'],
  ])('writes out %i paise', (paise, words) => {
    expect(amountInWords(paise)).toBe(words);
  });
});
