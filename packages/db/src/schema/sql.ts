import { sql } from 'drizzle-orm';

// Constants of our own, written into the SQL because a constraint takes no parameters.
export const oneOf = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));
