/** The cash drawer of each branch: opening, expected, counted and why they differ. */
import type { CashCount, CashDay, CashDrawer } from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatDate, formatDateTime, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { CountForm, OpeningForm } from './CashForms.tsx';
import { PettyCashForm } from './ExpenseForms.tsx';
import { useRefreshOnReturn } from './useRefreshOnReturn.ts';

function useWords() {
  const { locale, t } = useI18n();
  const words = t.cash;
  const money = (paise: number) => formatMoney(locale, paise);
  const difference = (paise: number) =>
    paise === 0 ? words.matches : paise < 0 ? words.short(money(-paise)) : words.over(money(paise));
  return { locale, t, words, money, difference };
}

function CountLine({ count, dated }: { count: CashCount; dated?: boolean }) {
  const { locale, words, money, difference } = useWords();
  return (
    <>
      <p className={count.differencePaise === 0 ? 'font-medium' : 'font-medium text-warning'}>
        {dated && `${formatDate(locale, count.date)}: `}
        {words.counted(money(count.countedPaise), money(count.expectedPaise))}
        {' · '}
        {difference(count.differencePaise)}
      </p>
      <p className="ck-user-text text-muted">
        {[formatDateTime(locale, new Date(count.countedAt)), count.countedBy, count.reason]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </>
  );
}

function Drawer({
  drawer,
  open,
  mayCount,
  mayRecord,
  named,
  onChanged,
}: {
  drawer: CashDrawer;
  /** Today's drawer, which can still be written to. */
  open: boolean;
  mayCount: boolean;
  mayRecord: boolean;
  named: boolean;
  onChanged: () => void;
}) {
  const { t, words, money, difference } = useWords();
  const [spending, setSpending] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [said, setSaid] = useState<string>();
  const { opening, expectedPaise, counts } = drawer;
  const [standing, ...replaced] = counts;
  const writable = open && mayCount;
  const title = named ? words.drawerAt(drawer.name) : words.drawer;

  const saved = (message: string) => {
    setSaid(message);
    setReopening(false);
    setSpending(false);
    onChanged();
  };

  const rows = [
    [words.opening, opening ? money(opening.openingPaise) : words.notRecorded],
    [words.received, money(drawer.receivedPaise)],
    [words.returned, money(drawer.returnedPaise)],
    [words.paidOut, money(drawer.paidOutPaise)],
    [words.expected, expectedPaise === null ? words.needsOpening : money(expectedPaise)],
  ] as const;

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="ck-user-text text-heading">{title}</h2>
      {said && <p role="status">{said}</p>}
      <dl className="grid grid-cols-[auto_auto] justify-start gap-x-6 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="text-end font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {drawer.paidOut.length > 0 && (
        <ul aria-label={words.paidOut} className="flex flex-col gap-1">
          {drawer.paidOut.map((one) => (
            <li key={one.id} className="ck-user-text text-muted">
              {[one.description, money(one.amountPaise), one.paidBy].filter(Boolean).join(' · ')}
            </li>
          ))}
        </ul>
      )}
      {writable &&
        mayRecord &&
        (spending ? (
          <PettyCashForm
            branchId={drawer.branchId}
            onSaved={() => saved(t.expenses.recorded)}
            onDiscard={() => setSpending(false)}
          />
        ) : (
          <Button
            className="self-start"
            onClick={() => {
              setSaid(undefined);
              setSpending(true);
            }}
          >
            {t.expenses.pettyTitle}
          </Button>
        ))}
      {opening?.reason && (
        <p className="ck-user-text text-muted">
          {words.openingDiffered(
            difference(opening.openingPaise - (opening.carriedPaise ?? 0)),
            [opening.reason, opening.recordedBy].filter(Boolean).join(' · '),
          )}
        </p>
      )}
      {writable && (!opening || reopening) && (
        <OpeningForm
          branchId={drawer.branchId}
          carriedPaise={drawer.carriedPaise}
          onSaved={saved}
          onDiscard={opening ? () => setReopening(false) : undefined}
        />
      )}
      {writable && opening && !reopening && (
        <Button variant="quiet" className="self-start" onClick={() => setReopening(true)}>
          {words.changeOpening}
        </Button>
      )}
      {drawer.changedSinceCount && standing && (
        <p className="text-warning">
          {expectedPaise === null
            ? words.changed
            : words.changedNow(
                money(expectedPaise),
                difference(standing.countedPaise - expectedPaise),
              )}
        </p>
      )}
      {writable && expectedPaise !== null && !reopening && (
        <CountForm
          // A new count, or money moving, starts the form afresh.
          key={`${standing?.id ?? ''}:${String(expectedPaise)}`}
          branchId={drawer.branchId}
          expectedPaise={expectedPaise}
          again={standing !== undefined}
          onSaved={saved}
          onStale={onChanged}
        />
      )}
      {standing ? (
        <div>
          <CountLine count={standing} />
        </div>
      ) : (
        <p className="text-muted">{words.notCounted}</p>
      )}
      {replaced.length > 0 && (
        <>
          <h3 className="font-medium">{words.replaced}</h3>
          <ul aria-label={words.replaced} className="flex flex-col gap-2">
            {replaced.map((count) => (
              <li key={count.id}>
                <CountLine count={count} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function CashPanel({ roles, active }: { roles: readonly StaffRole[]; active: boolean }) {
  const { t, words } = useWords();
  /** Empty means today, as the hub has it. */
  const [date, setDate] = useState('');
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);
  const { answer, problem, refresh } = useAnswer<CashDay>(
    '/api/billing/cash',
    opened ? (date ? { date } : {}) : undefined,
  );
  useRefreshOnReturn(active, refresh);
  const failed =
    problem === 'unreachable' ? t.billing.needsHub : problem ? t.billing.loadFailed : t.ui.loading;

  return (
    <div className="flex flex-col gap-4">
      <TextField
        label={t.billing.date}
        type="date"
        max={answer?.today}
        value={date || (answer?.today ?? '')}
        onChange={(event) => setDate(event.target.value)}
      />
      {(!answer || problem) && <p className={problem ? 'text-warning' : 'text-muted'}>{failed}</p>}
      {answer?.drawers.map((drawer) => (
        <Drawer
          key={`${answer.date}:${drawer.branchId}`}
          drawer={drawer}
          open={answer.date === answer.today}
          mayCount={allows(roles, BILLING_PERMISSIONS.countCash)}
          mayRecord={allows(roles, BILLING_PERMISSIONS.recordExpenses)}
          named={answer.drawers.length > 1}
          onChanged={refresh}
        />
      ))}
      {answer && answer.earlier.length > 0 && (
        <section aria-label={words.earlier} className="flex flex-col gap-2">
          <h2 className="text-heading">{words.earlier}</h2>
          <ul className="flex flex-col gap-2">
            {answer.earlier.map((count) => (
              <li key={count.id}>
                <CountLine count={count} dated />
                {answer.drawers.length > 1 && (
                  <p className="text-muted">
                    {answer.drawers.find((one) => one.branchId === count.branchId)?.name}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
