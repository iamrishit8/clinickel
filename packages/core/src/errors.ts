import type { ErrorCode, FieldIssue } from '@clinickel/contracts';

/**
 * An expected failure. The message is shown to the person using the app, so it
 * must never contain another person's data or internal details.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly code: ErrorCode;
  readonly issues: FieldIssue[] | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    options?: ErrorOptions & { issues?: FieldIssue[] },
  ) {
    super(message, options);
    this.code = code;
    this.issues = options?.issues;
  }
}
