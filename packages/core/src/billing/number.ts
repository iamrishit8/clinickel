/**
 * Bill numbers. The hub and the cloud issue with no way to ask each other, so each numbers a
 * series of its own for each branch, consecutive through a financial year (April to March). GST
 * allows several series and at most 16 characters, such as `4KH/2627-00001`.
 */

/** Which server issues: `H` the clinic's hub, `C` the cloud. */
export type IssuingPoint = 'H' | 'C';

/** Two characters that stay the same for a branch, whatever it is renamed to. */
const branchCode = (branchId: string) =>
  (parseInt(branchId.slice(-6), 16) % 1296).toString(36).toUpperCase().padStart(2, '0');

export const billSeries = (branchId: string, point: IssuingPoint) =>
  `${branchCode(branchId)}${point}`;

/** Credit notes are numbered apart from bills: `4KHN/2627-00001`. */
export const creditNoteSeries = (branchId: string, point: IssuingPoint) =>
  `${billSeries(branchId, point)}N`;

/** `date` is the day in India, `YYYY-MM-DD`. 2026-04-01 to 2027-03-31 is `2627`. */
export function financialYear(date: string): string {
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${String(year % 100).padStart(2, '0')}${String((year + 1) % 100).padStart(2, '0')}`;
}

export const billNumber = (series: string, year: string, sequence: number) =>
  `${series}/${year}-${String(sequence).padStart(5, '0')}`;
