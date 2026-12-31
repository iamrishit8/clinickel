/**
 * Saving an edit without undoing someone else's: only the fields the person changed are written,
 * and a field changed by both is refused so that they look again.
 */

/** Fields that mean nothing apart. */
const TOGETHER: readonly (readonly string[])[] = [['dateOfBirth', 'dateOfBirthEstimated']];

/**
 * `seen` is the record as the form opened, `sent` as it was saved, `current` as it is now.
 * Returns what to save, or nothing when the two edits clash.
 */
export function applyEdit<Details extends object>(
  seen: Details,
  sent: Details,
  current: Details,
): Details | undefined {
  const next: Details = { ...current };
  for (const field of Object.keys(sent) as (keyof Details & string)[]) {
    const set = (TOGETHER.find((group) => group.includes(field)) ?? [field]) as (keyof Details)[];
    const differ = (a: Details, b: Details) => set.some((one) => a[one] !== b[one]);
    if (!differ(seen, sent)) continue;
    if (differ(seen, current) && differ(sent, current)) return undefined;
    next[field] = sent[field];
  }
  return next;
}
