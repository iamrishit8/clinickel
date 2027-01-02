/**
 * Recording expenses, paying them and keeping the vendor list. The hub records all of it, so it
 * needs the hub but no internet. Nothing is queued on the device: pressing again records once.
 */
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAY_METHODS,
  MAX_BILL_PAISE,
  MAX_EXPENSE_DESCRIPTION,
  MAX_PAYMENT_REFERENCE,
  MAX_VENDOR_BILL_NUMBER,
  MAX_VENDOR_NAME,
  type Expense,
  type ExpenseBook,
  type ExpenseCategory,
  type Vendor,
} from '@clinickel/contracts';
import { isGstin, looksLikeCardNumber, paiseFromRupees, rupeesFromPaise } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';

function SaveForm({
  title,
  help,
  confirm,
  path,
  body,
  onSaved,
  onDiscard,
  children,
}: {
  title: string;
  help: string;
  confirm: string;
  path: string;
  /** Absent while what is above is not yet right. */
  body: object | undefined;
  onSaved: () => void;
  onDiscard: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const words = t.expenses;
  const send = useRepeatablePost();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body || pending) return;
    setPending(true);
    setError(undefined);
    try {
      await send(path, body);
      onSaved();
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict' || code === 'validation_failed'
            ? (thrown as ApiError).message
            : code === 'forbidden' || code === 'unauthenticated'
              ? t.payments.notAllowed
              : words.failed,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      aria-label={title}
      className="flex w-full flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => void submit(event)}
      onChange={() => setError(undefined)}
      noValidate
    >
      <h2 className="ck-user-text font-medium">{title}</h2>
      <p className="text-muted">{help}</p>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!body || pending}>
          {confirm}
        </Button>
        <Button variant="quiet" onClick={onDiscard}>
          {t.billing.discard}
        </Button>
      </div>
    </form>
  );
}

const amountOf = (typed: string) => paiseFromRupees(typed, MAX_BILL_PAISE) || undefined;

function AmountField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <TextField
      label={label}
      inputMode="decimal"
      autoComplete="off"
      error={value.trim() && !amountOf(value) ? t.payments.badAmount : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function BranchField({
  branches,
  value,
  onChange,
}: {
  branches: ExpenseBook['branches'];
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  if (branches.length < 2) return null;
  return (
    <SelectField
      label={t.expenses.branch}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      options={branches.map((one) => ({ value: one.id, label: one.name }))}
    />
  );
}

/** How money goes out, and the number that traces it. */
function usePaying(today: string) {
  const [method, setMethod] = useState<string>('cash');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const dated = method !== 'cash';
  return {
    method,
    setMethod,
    reference,
    setReference,
    paidOn: paidOn || today,
    setPaidOn,
    today,
    dated,
    card: looksLikeCardNumber(reference),
    body: (amountPaise: number) => ({
      method,
      amountPaise,
      ...(reference.trim() && { reference: reference.trim() }),
      ...(dated && paidOn && { paidOn }),
    }),
  };
}

function PayingFields({
  paying,
  optional,
}: {
  paying: ReturnType<typeof usePaying>;
  /** May also be left unpaid. */
  optional?: boolean;
}) {
  const { t } = useI18n();
  const words = t.expenses;
  return (
    <>
      <SelectField
        label={words.method}
        value={paying.method}
        onChange={(event) => paying.setMethod(event.target.value)}
        options={[
          ...(optional ? [{ value: '', label: words.payLater }] : []),
          ...EXPENSE_PAY_METHODS.map((one) => ({ value: one, label: words.methods[one] })),
        ]}
      />
      {paying.method !== '' && paying.dated && (
        <>
          <TextField
            label={words.reference}
            autoComplete="off"
            maxLength={MAX_PAYMENT_REFERENCE}
            error={paying.card ? words.cardNumber : undefined}
            value={paying.reference}
            onChange={(event) => paying.setReference(event.target.value)}
          />
          <TextField
            label={words.paidOn}
            type="date"
            max={paying.today}
            value={paying.paidOn}
            onChange={(event) => paying.setPaidOn(event.target.value)}
          />
        </>
      )}
    </>
  );
}

const categoriesOf = (words: Record<ExpenseCategory, string>) =>
  EXPENSE_CATEGORIES.map((one) => ({ value: one, label: words[one] }));

export function ExpenseForm({
  book,
  onSaved,
  onDiscard,
}: {
  book: ExpenseBook;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const words = t.expenses;
  const [branchId, setBranchId] = useState(book.branches[0]?.id ?? '');
  const [vendorId, setVendorId] = useState('');
  const [category, setCategory] = useState<string>('supplies');
  const [description, setDescription] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState(book.today);
  const [amount, setAmount] = useState('');
  const [gst, setGst] = useState('');
  const [paid, setPaid] = useState('');
  const paying = usePaying(book.today);

  const amountPaise = amountOf(amount);
  const gstPaise = gst.trim() ? paiseFromRupees(gst, MAX_BILL_PAISE) : 0;
  // Left empty, the whole amount is paid.
  const paidPaise = paid.trim() ? amountOf(paid) : amountPaise;
  const gstWrong = gstPaise === undefined || (amountPaise !== undefined && gstPaise > amountPaise);
  const paidWrong =
    paying.method !== '' &&
    amountPaise !== undefined &&
    (paidPaise === undefined || paidPaise > amountPaise);
  const ready =
    description.trim().length >= 3 &&
    amountPaise !== undefined &&
    !gstWrong &&
    !paidWrong &&
    !paying.card &&
    billDate !== '' &&
    // Money cannot be owed to nobody.
    (vendorId !== '' || (paying.method !== '' && paidPaise === amountPaise));

  return (
    <SaveForm
      title={words.newTitle}
      help={words.newHelp}
      confirm={words.record}
      path="/api/billing/expenses/record"
      body={
        ready
          ? {
              branchId,
              ...(vendorId && { vendorId }),
              category,
              description: description.trim(),
              ...(billNumber.trim() && { billNumber: billNumber.trim() }),
              billDate,
              amountPaise,
              gstPaise,
              ...(paying.method && paidPaise && { payment: paying.body(paidPaise) }),
            }
          : undefined
      }
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <BranchField branches={book.branches} value={branchId} onChange={setBranchId} />
      <SelectField
        label={words.vendor}
        value={vendorId}
        onChange={(event) => setVendorId(event.target.value)}
        options={[
          { value: '', label: words.noVendor },
          ...book.vendors
            .filter((one) => one.active)
            .map((one) => ({ value: one.id, label: one.name })),
        ]}
      />
      <SelectField
        label={words.category}
        value={category}
        onChange={(event) => setCategory(event.target.value)}
        options={categoriesOf(words.categories)}
      />
      <TextField
        label={words.description}
        autoComplete="off"
        maxLength={MAX_EXPENSE_DESCRIPTION}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <TextField
        label={words.billNumber}
        autoComplete="off"
        maxLength={MAX_VENDOR_BILL_NUMBER}
        value={billNumber}
        onChange={(event) => setBillNumber(event.target.value)}
      />
      <TextField
        label={words.billDate}
        type="date"
        max={book.today}
        value={billDate}
        onChange={(event) => setBillDate(event.target.value)}
      />
      <AmountField label={words.amount} value={amount} onChange={setAmount} />
      <TextField
        label={words.gst}
        inputMode="decimal"
        autoComplete="off"
        error={gst.trim() && gstWrong ? words.badGst : undefined}
        value={gst}
        onChange={(event) => setGst(event.target.value)}
      />
      <PayingFields paying={paying} optional />
      {paying.method !== '' && (
        <TextField
          label={words.paidNow}
          hint={words.paidNowHelp}
          inputMode="decimal"
          autoComplete="off"
          error={paid.trim() && paidWrong ? t.payments.badAmount : undefined}
          value={paid}
          onChange={(event) => setPaid(event.target.value)}
        />
      )}
    </SaveForm>
  );
}

export function PayForm({
  book,
  expense,
  onSaved,
  onDiscard,
}: {
  book: ExpenseBook;
  expense: Expense;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const words = t.expenses;
  const [branchId, setBranchId] = useState(expense.branchId);
  const [amount, setAmount] = useState(rupeesFromPaise(expense.duePaise));
  const paying = usePaying(book.today);
  const amountPaise = amountOf(amount);
  const ready = amountPaise !== undefined && amountPaise <= expense.duePaise && !paying.card;

  return (
    <SaveForm
      title={words.payTitle(expense.description)}
      help={words.payHelp}
      confirm={words.recordPayment}
      path="/api/billing/expenses/pay"
      body={ready ? { expenseId: expense.id, branchId, ...paying.body(amountPaise) } : undefined}
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <BranchField branches={book.branches} value={branchId} onChange={setBranchId} />
      <AmountField label={words.paying} value={amount} onChange={setAmount} />
      <PayingFields paying={paying} />
    </SaveForm>
  );
}

export function VendorForm({
  vendor,
  onSaved,
  onDiscard,
}: {
  /** Absent to add one. */
  vendor: Vendor | undefined;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const words = t.expenses;
  const [name, setName] = useState(vendor?.name ?? '');
  const [phone, setPhone] = useState(vendor?.phone ?? '');
  const [gstin, setGstin] = useState(vendor?.gstin ?? '');
  const [active, setActive] = useState(vendor?.active ?? true);
  const number = gstin.trim().toUpperCase();
  const digits = phone.replace(/[\s-]/g, '');
  const badPhone = digits !== '' && !/^\+?\d{8,15}$/.test(digits);
  const badGstin = number !== '' && !isGstin(number);
  const ready = name.trim().length >= 2 && !badPhone && !badGstin;

  return (
    <SaveForm
      title={vendor ? words.editVendor(vendor.name) : words.addVendor}
      help={words.vendorHelp}
      confirm={words.saveVendor}
      path="/api/billing/vendors/save"
      body={
        ready
          ? {
              ...(vendor && { vendorId: vendor.id }),
              name: name.trim(),
              phone: digits || null,
              gstin: number || null,
              active,
            }
          : undefined
      }
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <TextField
        label={words.vendorName}
        autoComplete="off"
        maxLength={MAX_VENDOR_NAME}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <TextField
        label={words.phone}
        inputMode="tel"
        autoComplete="off"
        error={badPhone ? words.badPhone : undefined}
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
      />
      <TextField
        label={words.gstin}
        autoComplete="off"
        maxLength={15}
        error={number.length === 15 && badGstin ? words.badGstin : undefined}
        value={gstin}
        onChange={(event) => setGstin(event.target.value)}
      />
      {vendor && (
        <SelectField
          label={words.inUse}
          value={active ? 'yes' : 'no'}
          onChange={(event) => setActive(event.target.value === 'yes')}
          options={[
            { value: 'yes', label: words.open },
            { value: 'no', label: words.closed },
          ]}
        />
      )}
    </SaveForm>
  );
}

/** Small things paid for out of the drawer, recorded where the drawer is. */
export function PettyCashForm({
  branchId,
  onSaved,
  onDiscard,
}: {
  branchId: string;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const words = t.expenses;
  const [category, setCategory] = useState<string>('supplies');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const amountPaise = amountOf(amount);
  const ready = amountPaise !== undefined && description.trim().length >= 3;

  return (
    <SaveForm
      title={words.pettyTitle}
      help={words.pettyHelp}
      confirm={words.recordPetty}
      path="/api/billing/expenses/record"
      body={
        ready
          ? {
              branchId,
              category,
              description: description.trim(),
              amountPaise,
              gstPaise: 0,
              payment: { method: 'cash', amountPaise },
            }
          : undefined
      }
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <TextField
        label={words.description}
        autoComplete="off"
        maxLength={MAX_EXPENSE_DESCRIPTION}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <SelectField
        label={words.category}
        value={category}
        onChange={(event) => setCategory(event.target.value)}
        options={categoriesOf(words.categories)}
      />
      <AmountField label={words.amount} value={amount} onChange={setAmount} />
    </SaveForm>
  );
}
