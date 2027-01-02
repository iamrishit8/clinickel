/** Which dates a certificate may state. */
import type { CertificateContent } from '@clinickel/contracts';

/** How far before the day of issue a rest or fitness date may go. */
export const MAX_BACKDATED_DAYS = 30;
/** How far ahead of the day of issue it may start. */
export const MAX_AHEAD_DAYS = 30;
export const MAX_REST_DAYS = 180;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Both the first and the last day count. */
export const restDays = (from: string, to: string) => daysBetween(from, to) + 1;

export type CertificateProblem = 'endsBeforeStart' | 'restTooLong' | 'tooEarly' | 'tooLate';

export function certificateProblem(
  content: CertificateContent,
  today: string,
): CertificateProblem | undefined {
  if (content.kind === 'referral') return undefined;
  const start = content.kind === 'medical' ? content.restFrom : content.fitFrom;
  if (daysBetween(start, today) > MAX_BACKDATED_DAYS) return 'tooEarly';
  if (daysBetween(today, start) > MAX_AHEAD_DAYS) return 'tooLate';
  if (content.kind !== 'medical') return undefined;
  const days = restDays(content.restFrom, content.restTo);
  if (days < 1) return 'endsBeforeStart';
  return days > MAX_REST_DAYS ? 'restTooLong' : undefined;
}

export type { CertificateContent, CertificateSheet } from '@clinickel/contracts';
