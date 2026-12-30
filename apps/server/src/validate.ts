import { AppError } from '@clinickel/core';
import type { z } from 'zod';

/** Parses untrusted input. Internal data that fails a schema should use `parse` and stay a 500. */
export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
): z.output<Schema> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new AppError('validation_failed', 'Some details are missing or incorrect.', {
    issues: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  });
}
