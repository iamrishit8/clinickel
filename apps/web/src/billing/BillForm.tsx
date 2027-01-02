/**
 * A new bill: items chosen from the price list, with the total and tax shown before it is issued.
 * The hub numbers and prices it, so it needs the hub but no internet. Nothing is queued on the
 * device: with the hub out of reach the choices stay on screen, and pressing again issues once.
 */
import {
  MAX_BILL_LINES,
  MAX_BILL_PAISE,
  MAX_DISCOUNT_REASON,
  MAX_QUANTITY,
  type PriceList,
} from '@clinickel/contracts';
import {
  billDocument,
  billLines,
  billTotals,
  mostDiscount,
  paiseFromRupees,
  type Charge,
} from '@clinickel/core';
import { formatMoney, formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { usePriceList } from './usePriceList.ts';

interface Chosen {
  ref: string;
  quantity: string;
}

/** Everything that can be billed, under a name that survives a change of price. */
function offers(prices: PriceList, words: ReturnType<typeof useI18n>['t']['billing']) {
  const fee = (doctorId: string, name: string, followUp: boolean, paise: number) => ({
    ref: `${followUp ? 'follow-up' : 'consultation'}:${doctorId}`,
    label: followUp ? words.followUpWith(name) : words.consultationWith(name),
    line: { kind: 'consultation' as const, doctorId, followUp },
    charge: { unitPricePaise: paise, gstRate: null, taxCode: null },
  });
  return [
    ...prices.consultations.flatMap((one) => [
      fee(one.doctorId, one.name, false, one.consultationFeePaise),
      fee(one.doctorId, one.name, true, one.followUpFeePaise),
    ]),
    ...prices.services
      .filter((one) => one.active)
      .map((one) => ({
        ref: `service:${one.id}`,
        label: one.name,
        line: { kind: 'service' as const, serviceId: one.id },
        charge: { unitPricePaise: one.pricePaise, gstRate: one.gstRate, taxCode: one.taxCode },
      })),
  ];
}

export function BillForm({
  patient,
  onIssued,
  onAsked,
  onDiscard,
}: {
  patient: { id: string; fullName: string };
  onIssued: (number: string) => void;
  /** The discount has gone to the owner, and no bill has been issued. */
  onAsked: () => void;
  onDiscard: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.billing;
  const money = (paise: number) => formatMoney(locale, paise);
  const { answer: prices, problem, refresh } = usePriceList();
  const send = useRepeatablePost();
  const [branch, setBranch] = useState('');
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [discount, setDiscount] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  if (!prices) {
    return (
      <p className={problem ? 'text-warning' : 'text-muted'}>
        {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
      </p>
    );
  }

  const branchId = branch || (prices.branches[0]?.id ?? '');
  const registered = prices.branches.some((one) => one.id === branchId && one.gstin !== null);
  const all = offers(prices, words);
  // An item withdrawn since it was chosen drops off.
  const lines = chosen.flatMap((one) => {
    const offer = all.find((each) => each.ref === one.ref);
    const quantity = Number(one.quantity);
    const whole = Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_QUANTITY;
    return offer ? [{ ...one, offer, count: whole ? quantity : 0 }] : [];
  });
  const charged = lines.map((one): Charge => ({
    ...one.offer.charge,
    description: one.offer.label,
    quantity: one.count,
  }));
  const grossPaise = charged.reduce((sum, one) => sum + one.unitPricePaise * one.quantity, 0);
  const typed = discount.trim() === '' ? 0 : paiseFromRupees(discount, MAX_BILL_PAISE);
  const wrongDiscount = typed === undefined || typed > grossPaise;
  const discountPaise = wrongDiscount ? 0 : typed;
  const most = mostDiscount(grossPaise, prices.discountLimitPercent);
  const needsOwner = discountPaise > most;
  const priced = billLines(charged, registered, discountPaise);
  const totals = billTotals(priced);
  const ready =
    lines.length > 0 &&
    lines.every((one) => one.count > 0) &&
    !wrongDiscount &&
    (discountPaise === 0 || reason.trim().length >= 3);

  const change = (next: Chosen[]) => {
    setChosen(next);
    setError(undefined);
  };

  async function issue(event: FormEvent) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const bill = {
        patientId: patient.id,
        branchId,
        lines: lines.map((one) => ({
          ...one.offer.line,
          quantity: one.count,
          pricePaise: one.offer.charge.unitPricePaise,
        })),
        ...(discountPaise > 0 && { discount: { paise: discountPaise, reason: reason.trim() } }),
      };
      if (needsOwner) {
        await send('/api/billing/discounts/ask', bill);
        onAsked();
      } else {
        const { result } = await send<{ result: { number: string } }>('/api/billing/issue', bill);
        onIssued(result.number);
      }
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      if (code === 'conflict') refresh();
      setError(
        code === 'unreachable'
          ? needsOwner
            ? t.discounts.notAsked
            : words.notIssued
          : code === 'conflict'
            ? words.pricesChanged
            : code === 'forbidden' || code === 'unauthenticated'
              ? words.refused
              : words.failed,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      aria-label={words.billFor(patient.fullName)}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => void issue(event)}
      noValidate
    >
      <h2 className="ck-user-text text-heading">{words.billFor(patient.fullName)}</h2>
      {prices.branches.length > 1 && (
        <SelectField
          label={words.branch}
          value={branchId}
          onChange={(event) => {
            setBranch(event.target.value);
            setError(undefined);
          }}
          options={prices.branches.map((one) => ({ value: one.id, label: one.name }))}
        />
      )}
      {all.length === 0 ? (
        <p className="text-muted">{words.nothingPriced}</p>
      ) : (
        <SelectField
          label={words.addItem}
          value=""
          disabled={chosen.length >= MAX_BILL_LINES}
          onChange={(event) => {
            const ref = event.target.value;
            if (!ref) return;
            const has = chosen.some((one) => one.ref === ref);
            change(
              has
                ? chosen.map((one) =>
                    one.ref === ref ? { ref, quantity: String(Number(one.quantity) + 1) } : one,
                  )
                : [...chosen, { ref, quantity: '1' }],
            );
          }}
          options={[
            { value: '', label: words.chooseItem },
            ...all.map((one) => ({
              value: one.ref,
              label: `${one.label} · ${money(one.charge.unitPricePaise)}`,
            })),
          ]}
        />
      )}
      <ul className="flex flex-col gap-3">
        {lines.map((one, index) => (
          <li key={one.ref} className="flex flex-col gap-1 border-t border-border pt-2">
            <p className="flex justify-between gap-3">
              <span className="ck-user-text font-medium">{one.offer.label}</span>
              <span className="shrink-0">{money(priced[index]?.amountPaise ?? 0)}</span>
            </p>
            <p className="text-muted">
              {money(one.offer.charge.unitPricePaise)}
              {' · '}
              {priced[index]?.gstRate == null
                ? words.exempt
                : words.taxNote(String(priced[index].gstRate))}
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <TextField
                label={words.quantity}
                aria-label={words.quantityOf(one.offer.label)}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_QUANTITY}
                value={one.quantity}
                onChange={(event) =>
                  change(
                    chosen.map((each) =>
                      each.ref === one.ref ? { ...each, quantity: event.target.value } : each,
                    ),
                  )
                }
              />
              <Button
                variant="quiet"
                aria-label={words.removeNamed(one.offer.label)}
                onClick={() => change(chosen.filter((each) => each.ref !== one.ref))}
              >
                {words.remove}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {lines.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border pt-2">
          <p className="text-muted">
            {words.documents[billDocument(priced, registered)]}
            {!registered && ` · ${words.noGstin}`}
          </p>
          {totals.cgstPaise > 0 && (
            <p className="text-muted">
              {words.taxable} {money(totals.taxablePaise)} · {words.cgst} {money(totals.cgstPaise)}{' '}
              · {words.sgst} {money(totals.sgstPaise)}
            </p>
          )}
          {all.length > 0 && (
            <div className="flex flex-col gap-1">
              <TextField
                label={t.discounts.amount}
                inputMode="decimal"
                autoComplete="off"
                value={discount}
                onChange={(event) => {
                  setDiscount(event.target.value);
                  setError(undefined);
                }}
              />
              <p className="text-muted">
                {prices.discountLimitPercent < 100 &&
                  t.discounts.yourLimit(
                    formatNumber(locale, prices.discountLimitPercent),
                    money(most),
                  )}
              </p>
              {wrongDiscount && (
                <p role="alert" className="text-danger">
                  {t.discounts.wrongAmount}
                </p>
              )}
              {discountPaise > 0 && (
                <TextField
                  label={t.discounts.reason}
                  maxLength={MAX_DISCOUNT_REASON}
                  autoComplete="off"
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setError(undefined);
                  }}
                />
              )}
              {needsOwner && <p className="text-warning">{t.discounts.needsOwner}</p>}
            </div>
          )}
          <p className="flex justify-between gap-3 text-heading">
            <span>{words.total}</span>
            <output>{money(totals.totalPaise)}</output>
          </p>
          <p className="text-muted">{words.issueHelp}</p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!ready || pending}>
          {needsOwner ? t.discounts.ask : words.issue}
        </Button>
        <Button variant="quiet" onClick={onDiscard}>
          {words.discard}
        </Button>
      </div>
    </form>
  );
}
