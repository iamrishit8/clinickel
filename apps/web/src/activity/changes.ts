/** Turning what was recorded before and after into rows worth reading. */

export interface Change {
  field: string;
  before: unknown;
  after: unknown;
}

const fieldsOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** When both sides were recorded, only what differs; otherwise everything on the side there is. */
export function changesBetween(before: unknown, after: unknown): Change[] {
  const old = fieldsOf(before);
  const next = fieldsOf(after);
  const both = before !== null && after !== null;
  return [...new Set([...Object.keys(old), ...Object.keys(next)])]
    .filter((field) => !both || !same(old[field], next[field]))
    .map((field) => ({ field, before: old[field], after: next[field] }));
}
