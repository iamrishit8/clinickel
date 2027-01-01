/**
 * The highest token number this device has been shown today, for each doctor. It goes with every
 * request for a token, so that a hub restored from a backup does not give a number out twice.
 * Numbers only: nothing about any patient.
 */
const NAME = 'clinickel.tokens';

interface Kept {
  date: string;
  highest: Record<string, number>;
}

function read(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(NAME) ?? '') as Kept;
    if (typeof kept.date === 'string' && typeof kept.highest === 'object') return kept;
  } catch {
    // Nothing kept, or a browser that keeps nothing.
  }
  return { date: '', highest: {} };
}

export function highestSeen(date: string, branchId: string, staffId: string): number {
  const kept = read();
  return kept.date === date ? (kept.highest[`${branchId}:${staffId}`] ?? 0) : 0;
}

export function sawNumbers(
  date: string,
  branchId: string,
  tokens: readonly { staffId: string; number: number }[],
): void {
  const kept = read();
  // A new day starts again from nothing; an old answer arriving late changes nothing.
  if (date < kept.date) return;
  const highest = date === kept.date ? kept.highest : {};
  for (const { staffId, number } of tokens) {
    const series = `${branchId}:${staffId}`;
    highest[series] = Math.max(number, highest[series] ?? 0);
  }
  try {
    localStorage.setItem(NAME, JSON.stringify({ date, highest }));
  } catch {
    // The hub still numbers from its own database.
  }
}
