/** Comma-separated files that a spreadsheet opens safely. */

export type CsvValue = string | number | null;

function cell(value: CsvValue): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  // Text starting so would be run as a formula by a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const csvFile = (rows: readonly (readonly CsvValue[])[]) =>
  rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('');

/** Rupees with their paise, as a number a spreadsheet can add up. */
export const rupees = (paise: number) => paise / 100;
