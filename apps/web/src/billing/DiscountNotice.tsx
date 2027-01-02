/** Says on every screen that a discount is waiting: for the owner to answer, or the desk to bill. */
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { allows } from '../patients/allows.ts';
import { hrefFor } from '../shell/routes.ts';
import { useDiscountsWaiting } from './useDiscountsWaiting.ts';

export function DiscountNotice({ roles }: { roles: readonly StaffRole[] }) {
  const { locale, t } = useI18n();
  const { counts } = useDiscountsWaiting(allows(roles, BILLING_PERMISSIONS.readDiscounts));
  const owner = allows(roles, BILLING_PERMISSIONS.decideDiscount);
  const count = owner ? counts?.waiting : counts?.approved;
  if (!count) return null;
  const number = formatNumber(locale, count);
  return (
    <p role="status" className="text-warning">
      <a className="underline" href={hrefFor('billing')}>
        {owner ? t.discounts.waitingForYou(number) : t.discounts.readyToBill(number)}
      </a>
    </p>
  );
}
