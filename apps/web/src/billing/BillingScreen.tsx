/** Billing: the day's bills, money still due, the cash drawer, expenses, GST and the price list. */
import { BILLING_PERMISSIONS, INSURANCE_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Tabs } from '@clinickel/ui';
import { useState } from 'react';
import { OpenClaims } from '../insurance/OpenClaims.tsx';
import { allows } from '../patients/allows.ts';
import { CashPanel } from './CashPanel.tsx';
import { DayBills } from './DayBills.tsx';
import { DuesList } from './DuesList.tsx';
import { ExpensesPanel } from './ExpensesPanel.tsx';
import { GstPanel } from './GstPanel.tsx';
import { PriceListPanel } from './PriceListPanel.tsx';
import { usePriceList } from './usePriceList.ts';

export function BillingScreen({ roles }: { roles: readonly StaffRole[] }) {
  const { t } = useI18n();
  const words = t.billing;
  const [tab, setTab] = useState('bills');
  const { answer, problem, refresh } = usePriceList(tab === 'prices');

  return (
    <div>
      <Tabs
        label={t.sections.billing.label}
        value={tab}
        onValueChange={setTab}
        tabs={[
          {
            value: 'bills',
            label: words.bills,
            content: <DayBills roles={roles} active={tab === 'bills'} />,
          },
          {
            value: 'dues',
            label: words.dues,
            content: <DuesList roles={roles} active={tab === 'dues'} />,
          },
          ...(allows(roles, INSURANCE_PERMISSIONS.readClaims)
            ? [
                {
                  value: 'insurance',
                  label: t.insurance.tab,
                  content: <OpenClaims roles={roles} active={tab === 'insurance'} />,
                },
              ]
            : []),
          ...(allows(roles, BILLING_PERMISSIONS.readCash)
            ? [
                {
                  value: 'cash',
                  label: t.cash.tab,
                  content: <CashPanel roles={roles} active={tab === 'cash'} />,
                },
              ]
            : []),
          ...(allows(roles, BILLING_PERMISSIONS.readExpenses)
            ? [
                {
                  value: 'expenses',
                  label: t.expenses.tab,
                  content: <ExpensesPanel roles={roles} active={tab === 'expenses'} />,
                },
              ]
            : []),
          ...(allows(roles, BILLING_PERMISSIONS.readGst)
            ? [{ value: 'gst', label: t.gst.tab, content: <GstPanel active={tab === 'gst'} /> }]
            : []),
          {
            value: 'prices',
            label: words.priceList,
            content: answer ? (
              <PriceListPanel prices={answer} roles={roles} onChanged={refresh} />
            ) : (
              <p className={problem ? 'text-warning' : 'text-muted'}>
                {problem === 'unreachable'
                  ? words.needsHub
                  : problem
                    ? words.loadFailed
                    : t.ui.loading}
              </p>
            ),
          },
        ]}
      />
    </div>
  );
}
