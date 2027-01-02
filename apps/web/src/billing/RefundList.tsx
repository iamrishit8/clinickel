/** Money given back. */
import type { Refund } from '@clinickel/contracts';
import { formatDateTime, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { patientHref } from '../shell/routes.ts';

export function RefundList({
  refunds,
  label,
  /** Where the list spans patients, each names and links to theirs. */
  named = false,
}: {
  refunds: readonly Refund[];
  label: string;
  named?: boolean;
}) {
  const { locale, t } = useI18n();
  const words = t.payments;
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {refunds.map((one) => (
        <li key={one.id}>
          <p className="font-medium">
            {words.ways[one.method]} {formatMoney(locale, one.amountPaise)}
          </p>
          <p className="text-muted">
            {named && one.patientName && (
              <>
                <a className="ck-user-text underline" href={patientHref(one.patientId)}>
                  {one.patientName}
                </a>
                {' · '}
              </>
            )}
            {[
              formatDateTime(locale, new Date(one.refundedAt)),
              one.reference,
              one.refundedBy,
              one.reason,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </li>
      ))}
    </ul>
  );
}
