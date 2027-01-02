/** Money paid out: what is owed to vendors, a month's expenses and the vendor list. */
import type { Expense, ExpenseBook, ExpensePayment, Vendor } from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatDate, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { ExpenseForm, PayForm, VendorForm } from './ExpenseForms.tsx';
import { ReasonForm } from './ReasonForm.tsx';
import { useRefreshOnReturn } from './useRefreshOnReturn.ts';

function useWords() {
  const { locale, t } = useI18n();
  return {
    t,
    words: t.expenses,
    money: (paise: number) => formatMoney(locale, paise),
    day: (date: string) => formatDate(locale, date),
  };
}

interface Rights {
  pay: boolean;
  strike: boolean;
}

function StrikeButton({
  kind,
  id,
  label,
  title,
  onDone,
}: {
  kind: 'expense' | 'payment';
  id: string;
  label: string;
  title: string;
  onDone: () => void;
}) {
  const { words } = useWords();
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="quiet" onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return (
    <ReasonForm
      title={title}
      help={words.strikeHelp}
      confirm={words.strikeConfirm}
      path="/api/billing/expenses/strike"
      body={{ kind, id }}
      onDone={() => {
        setOpen(false);
        onDone();
      }}
      onDiscard={() => setOpen(false)}
    />
  );
}

function PaymentLine({
  payment,
  rights,
  onChanged,
}: {
  payment: ExpensePayment;
  rights: Rights;
  onChanged: () => void;
}) {
  const { words, money, day } = useWords();
  const said = words.payment(
    money(payment.amountPaise),
    words.methods[payment.method],
    day(payment.date),
  );
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className={payment.struck ? 'ck-user-text text-muted line-through' : 'ck-user-text'}>
        {[said, payment.reference, payment.paidBy].filter(Boolean).join(' · ')}
      </span>
      {payment.struck ? (
        <span className="ck-user-text text-warning">{words.struck(payment.struck.reason)}</span>
      ) : (
        rights.strike && (
          <StrikeButton
            kind="payment"
            id={payment.id}
            label={words.strikePayment}
            title={words.strikeNamed(said)}
            onDone={onChanged}
          />
        )
      )}
    </li>
  );
}

function ExpenseItem({
  book,
  expense,
  rights,
  onChanged,
}: {
  book: ExpenseBook;
  expense: Expense;
  rights: Rights;
  onChanged: () => void;
}) {
  const { words, money, day } = useWords();
  const [paying, setPaying] = useState(false);
  const { struck, duePaise, payments } = expense;
  const paidOver = expense.paidPaise - expense.amountPaise;
  const branch =
    book.branches.length > 1
      ? book.branches.find((one) => one.id === expense.branchId)?.name
      : undefined;

  return (
    <li
      aria-label={expense.description}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex flex-wrap justify-between gap-x-4">
        <span className="ck-user-text font-medium">{expense.description}</span>
        <span className={struck ? 'text-muted line-through' : 'font-medium'}>
          {money(expense.amountPaise)}
        </span>
      </div>
      <p className="ck-user-text text-muted">
        {[
          day(expense.billDate),
          expense.vendorName,
          words.categories[expense.category],
          expense.billNumber && words.billNamed(expense.billNumber),
          expense.gstPaise > 0 && words.gstIn(money(expense.gstPaise)),
          branch,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {struck ? (
        <p className="ck-user-text text-warning">{words.struck(struck.reason)}</p>
      ) : (
        <p className={duePaise > 0 || paidOver > 0 ? 'text-warning' : 'text-muted'}>
          {duePaise > 0
            ? words.due(money(duePaise))
            : paidOver > 0
              ? words.paidOver(money(paidOver))
              : words.paidInFull}
        </p>
      )}
      {payments.length > 0 && (
        <ul aria-label={words.payments} className="flex flex-col gap-1">
          {payments.map((payment) => (
            <PaymentLine key={payment.id} payment={payment} rights={rights} onChanged={onChanged} />
          ))}
        </ul>
      )}
      {paying && duePaise > 0 ? (
        <PayForm
          book={book}
          expense={expense}
          onSaved={() => {
            setPaying(false);
            onChanged();
          }}
          onDiscard={() => setPaying(false)}
        />
      ) : (
        <div className="flex flex-wrap items-start gap-2">
          {rights.pay && duePaise > 0 && (
            <Button onClick={() => setPaying(true)}>{words.pay}</Button>
          )}
          {rights.strike && !struck && payments.every((one) => one.struck) && (
            <StrikeButton
              kind="expense"
              id={expense.id}
              label={words.strikeExpense}
              title={words.strikeNamed(expense.description)}
              onDone={onChanged}
            />
          )}
        </div>
      )}
    </li>
  );
}

export function ExpensesPanel({ roles, active }: { roles: readonly StaffRole[]; active: boolean }) {
  const { t, words, money } = useWords();
  /** Empty means this month, as the hub has it. */
  const [month, setMonth] = useState('');
  const [adding, setAdding] = useState(false);
  /** The vendor being changed, or `new`. */
  const [editing, setEditing] = useState<Vendor | 'new'>();
  const [said, setSaid] = useState<string>();
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);
  const { answer, problem, refresh } = useAnswer<ExpenseBook>(
    '/api/billing/expenses',
    opened ? (month ? { month } : {}) : undefined,
  );
  useRefreshOnReturn(active, refresh);
  const failed =
    problem === 'unreachable' ? t.billing.needsHub : problem ? t.billing.loadFailed : t.ui.loading;

  const rights: Rights = {
    pay: allows(roles, BILLING_PERMISSIONS.payVendors),
    strike: allows(roles, BILLING_PERMISSIONS.strikeExpenses),
  };
  const saved = (message: string) => {
    setSaid(message);
    setAdding(false);
    setEditing(undefined);
    refresh();
  };
  const list = (label: string, expenses: Expense[]) =>
    answer && (
      <ul aria-label={label} className="flex flex-col gap-3">
        {expenses.map((expense) => (
          <ExpenseItem
            key={expense.id}
            book={answer}
            expense={expense}
            rights={rights}
            onChanged={refresh}
          />
        ))}
      </ul>
    );

  return (
    <div className="flex flex-col gap-4">
      {(!answer || problem) && <p className={problem ? 'text-warning' : 'text-muted'}>{failed}</p>}
      {said && <p role="status">{said}</p>}
      {answer && (
        <>
          {adding ? (
            <ExpenseForm
              book={answer}
              onSaved={() => saved(words.recorded)}
              onDiscard={() => setAdding(false)}
            />
          ) : (
            <Button
              variant="primary"
              className="self-start"
              onClick={() => {
                setSaid(undefined);
                setAdding(true);
              }}
            >
              {words.newTitle}
            </Button>
          )}
          <section aria-label={words.owed} className="flex flex-col gap-2">
            <h2 className="text-heading">{words.owed}</h2>
            {answer.owed.length === 0 ? (
              <p className="text-muted">{words.nothingOwed}</p>
            ) : (
              list(words.owed, answer.owed)
            )}
          </section>
        </>
      )}
      <TextField
        label={words.month}
        type="month"
        max={answer?.today.slice(0, 7)}
        value={month || (answer?.month ?? '')}
        onChange={(event) => setMonth(event.target.value)}
      />
      {answer && (
        <>
          <section aria-label={words.inMonth} className="flex flex-col gap-2">
            <h2 className="text-heading">{words.inMonth}</h2>
            <p className="text-muted">
              {words.totals(money(answer.totalPaise), money(answer.totalDuePaise))}
            </p>
            {answer.expenses.length === 0 ? (
              <p className="text-muted">{words.none}</p>
            ) : (
              list(words.inMonth, answer.expenses)
            )}
          </section>
          <section aria-label={words.vendors} className="flex flex-col gap-2">
            <h2 className="text-heading">{words.vendors}</h2>
            <ul className="flex flex-col gap-2">
              {answer.vendors.map((vendor) => (
                <li key={vendor.id} className="flex flex-wrap items-center gap-2">
                  <span className="ck-user-text">
                    {[
                      vendor.name,
                      vendor.phone,
                      vendor.gstin,
                      vendor.duePaise > 0 && words.due(money(vendor.duePaise)),
                      !vendor.active && words.closed,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <Button
                    variant="quiet"
                    aria-label={words.editVendor(vendor.name)}
                    onClick={() => {
                      setSaid(undefined);
                      setEditing(vendor);
                    }}
                  >
                    {words.edit}
                  </Button>
                </li>
              ))}
            </ul>
            {editing ? (
              <VendorForm
                key={editing === 'new' ? 'new' : editing.id}
                vendor={editing === 'new' ? undefined : editing}
                onSaved={() => saved(words.vendorSaved)}
                onDiscard={() => setEditing(undefined)}
              />
            ) : (
              <Button
                className="self-start"
                onClick={() => {
                  setSaid(undefined);
                  setEditing('new');
                }}
              >
                {words.addVendor}
              </Button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
