/** Every bill with money still to pay, oldest first. */
import type { Dues } from '@clinickel/contracts';
import type { StaffRole } from '@clinickel/core';
import { formatMoney, formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { useState } from 'react';
import { useAnswer } from '../patients/useAnswer.ts';
import { BillList } from './BillList.tsx';
import { useRefreshOnReturn } from './useRefreshOnReturn.ts';

export function DuesList({ roles, active }: { roles: readonly StaffRole[]; active: boolean }) {
  const { locale, t } = useI18n();
  const words = t.billing;
  // Not asked until first opened: reading it is logged against every patient listed.
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);
  const { answer, problem, refresh } = useAnswer<Dues>(
    '/api/billing/dues',
    opened ? {} : undefined,
  );
  useRefreshOnReturn(active, refresh);

  if (!answer) {
    return (
      <p className={problem ? 'text-warning' : 'text-muted'}>
        {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {problem && <p className="text-warning">{words.needsHub}</p>}
      {answer.count === 0 ? (
        <p className="text-muted">{words.noDues}</p>
      ) : (
        <p className="font-medium">
          {words.duesTotal(
            formatNumber(locale, answer.count),
            formatMoney(locale, answer.totalDuePaise),
          )}
        </p>
      )}
      {answer.count > answer.bills.length && (
        <p className="text-muted">{words.duesLimited(formatNumber(locale, answer.bills.length))}</p>
      )}
      {/* Kept when empty, so that what was just recorded is still said. */}
      <BillList bills={answer.bills} label={words.dues} named roles={roles} onChanged={refresh} />
    </div>
  );
}
