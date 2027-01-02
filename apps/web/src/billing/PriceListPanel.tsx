/** The price list and the branches' GSTINs and UPI IDs. Everyone at the counter reads them; the owner sets. */
import {
  GST_RATES,
  MAX_PRICE_PAISE,
  MAX_SERVICE_NAME,
  SERVICE_KINDS,
  type PriceList,
  type Service,
} from '@clinickel/contracts';
import {
  BILLING_PERMISSIONS,
  isGstin,
  isUpiId,
  paiseFromRupees,
  rupeesFromPaise,
  type StaffRole,
} from '@clinickel/core';
import { formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { allows } from '../patients/allows.ts';
import { SaveBar } from '../setup/SaveBar.tsx';
import { useSave } from '../setup/useSave.ts';

const empty = { name: '', kind: 'procedure', price: '', gst: '', taxCode: '' };

const typedFrom = (item: Service) => ({
  name: item.name,
  kind: item.kind,
  price: rupeesFromPaise(item.pricePaise),
  gst: item.gstRate === null ? '' : String(item.gstRate),
  taxCode: item.taxCode ?? '',
});

function ServiceForm({
  item,
  others,
  onSaved,
  onCancel,
}: {
  item: Service | undefined;
  /** To say that a name is taken before the hub has to. */
  others: readonly Service[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const words = useI18n().t.billing;
  const { pending, error, save, clear } = useSave(onSaved);
  const [typed, setTyped] = useState(item ? typedFrom(item) : empty);
  const [checked, setChecked] = useState(false);
  const set = (changes: Partial<typeof empty>) => {
    setTyped({ ...typed, ...changes });
    setChecked(false);
    clear();
  };
  const name = typed.name.trim();
  const pricePaise = paiseFromRupees(typed.price, MAX_PRICE_PAISE);
  const taken = others.some(
    (one) => one.active && one.id !== item?.id && one.name.toLowerCase() === name.toLowerCase(),
  );
  const wrong = {
    name: name.length < 2 ? words.badName : taken ? words.nameTaken : undefined,
    price: pricePaise === undefined ? words.badPrice : undefined,
    taxCode: /^(|\d{4}|\d{6}|\d{8})$/.test(typed.taxCode.trim()) ? undefined : words.badTaxCode,
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (wrong.name || wrong.price || wrong.taxCode) return;
    const saved = await save('/api/billing/services/save', {
      ...(item && { serviceId: item.id }),
      name,
      kind: typed.kind,
      pricePaise,
      gstRate: typed.gst === '' ? null : Number(typed.gst),
      taxCode: typed.taxCode.trim() || null,
      active: item?.active ?? true,
    });
    if (saved && !item) {
      setTyped(empty);
      setChecked(false);
    }
  }

  const title = item ? words.editNamed(item.name) : words.addService;
  return (
    <form
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <h2 className="ck-user-text text-heading">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={words.item}
          required
          maxLength={MAX_SERVICE_NAME}
          error={checked ? wrong.name : undefined}
          value={typed.name}
          onChange={(event) => set({ name: event.target.value })}
        />
        <SelectField
          label={words.kind}
          value={typed.kind}
          onChange={(event) => set({ kind: event.target.value })}
          options={SERVICE_KINDS.map((kind) => ({ value: kind, label: words.kinds[kind] }))}
        />
        <TextField
          label={words.price}
          hint={words.priceHelp}
          required
          inputMode="decimal"
          error={checked ? wrong.price : undefined}
          value={typed.price}
          onChange={(event) => set({ price: event.target.value })}
        />
        <SelectField
          label={words.gst}
          value={typed.gst}
          onChange={(event) => set({ gst: event.target.value })}
          options={[
            { value: '', label: words.exempt },
            ...GST_RATES.map((rate) => ({ value: String(rate), label: words.rate(String(rate)) })),
          ]}
        />
        <TextField
          label={words.taxCode}
          hint={words.taxCodeHelp}
          inputMode="numeric"
          maxLength={8}
          error={checked ? wrong.taxCode : undefined}
          value={typed.taxCode}
          onChange={(event) => set({ taxCode: event.target.value })}
        />
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <SaveBar pending={pending} error={error} label={item ? words.saveItem : words.addService} />
        {item && (
          <Button variant="quiet" onClick={onCancel}>
            {words.cancelEdit}
          </Button>
        )}
      </div>
    </form>
  );
}

function GstinForm({
  branch,
  onSaved,
}: {
  branch: PriceList['branches'][number];
  onSaved: () => void;
}) {
  const words = useI18n().t.billing;
  const { pending, error, save, clear } = useSave(onSaved);
  const [typed, setTyped] = useState(branch.gstin ?? '');
  const gstin = typed.trim().toUpperCase();
  const [checked, setChecked] = useState(false);
  const wrong = gstin !== '' && !isGstin(gstin);

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!wrong) {
      void save('/api/billing/gstin', { branchId: branch.id, gstin: gstin || null });
    }
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
      <TextField
        label={words.gstinFor(branch.name)}
        hint={words.gstinHelp}
        maxLength={15}
        autoComplete="off"
        autoCapitalize="characters"
        error={checked && wrong ? words.badGstin : undefined}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setChecked(false);
          clear();
        }}
      />
      <SaveBar pending={pending} error={error} label={words.saveGstin(branch.name)} />
    </form>
  );
}

function UpiIdForm({
  branch,
  onSaved,
}: {
  branch: PriceList['branches'][number];
  onSaved: () => void;
}) {
  const words = useI18n().t.payments;
  const { pending, error, save, clear } = useSave(onSaved);
  const [typed, setTyped] = useState(branch.upiId ?? '');
  const upiId = typed.trim();
  const [checked, setChecked] = useState(false);
  const wrong = upiId !== '' && !isUpiId(upiId);

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!wrong) {
      void save('/api/billing/upi-id', { branchId: branch.id, upiId: upiId || null });
    }
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
      <TextField
        label={words.upiIdFor(branch.name)}
        hint={words.upiIdHelp}
        maxLength={170}
        autoComplete="off"
        autoCapitalize="none"
        error={checked && wrong ? words.badUpiId : undefined}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setChecked(false);
          clear();
        }}
      />
      <SaveBar pending={pending} error={error} label={words.saveUpiId(branch.name)} />
    </form>
  );
}

function DiscountLimitForm({
  limit,
  onSaved,
}: {
  limit: PriceList['discountLimits'][number];
  onSaved: () => void;
}) {
  const words = useI18n().t.discounts;
  const { pending, error, save, clear } = useSave(onSaved);
  const [typed, setTyped] = useState(String(limit.maxPercent));
  const [checked, setChecked] = useState(false);
  const maxPercent = Number(typed);
  const wrong = !/^\d{1,3}$/.test(typed.trim()) || maxPercent > 100;

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!wrong) void save('/api/billing/discount-limit', { role: limit.role, maxPercent });
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
      <TextField
        label={words.limitFor[limit.role]}
        hint={words.limitHelp}
        inputMode="numeric"
        maxLength={3}
        autoComplete="off"
        error={checked && wrong ? words.badPercent : undefined}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setChecked(false);
          clear();
        }}
      />
      <SaveBar pending={pending} error={error} label={words.saveLimit} />
    </form>
  );
}

export function PriceListPanel({
  prices,
  roles,
  onChanged,
}: {
  prices: PriceList;
  roles: readonly StaffRole[];
  onChanged: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.billing;
  const maySave = allows(roles, BILLING_PERMISSIONS.saveServices);
  const { error, save } = useSave(onChanged);
  const [editing, setEditing] = useState<string>();
  const item = prices.services.find((one) => one.id === editing);

  const offer = ({ id, name, kind, pricePaise, gstRate, taxCode, active }: Service) =>
    void save('/api/billing/services/save', {
      serviceId: id,
      name,
      kind,
      pricePaise,
      gstRate,
      taxCode,
      active: !active,
    });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">{words.consultationsNote}</p>
      {prices.services.length === 0 ? (
        <p className="text-muted">{words.noItems}</p>
      ) : (
        <ul aria-label={words.priceList} className="flex flex-col gap-2">
          {prices.services.map((one) => (
            <li
              key={one.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3"
            >
              <div className="min-w-0">
                <p className="ck-user-text font-medium">
                  {one.name}
                  {!one.active && <span className="text-warning"> · {words.stopped}</span>}
                </p>
                <p className="text-muted">
                  {[
                    formatMoney(locale, one.pricePaise),
                    words.kinds[one.kind],
                    one.gstRate === null ? words.exempt : words.taxNote(String(one.gstRate)),
                    one.taxCode,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {maySave && (
                <div className="flex flex-wrap gap-2">
                  <Button aria-label={words.editNamed(one.name)} onClick={() => setEditing(one.id)}>
                    {words.edit}
                  </Button>
                  <Button
                    variant="quiet"
                    aria-label={(one.active ? words.stopNamed : words.offerNamed)(one.name)}
                    onClick={() => offer(one)}
                  >
                    {one.active ? words.stop : words.offer}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {allows(roles, BILLING_PERMISSIONS.setDiscountLimit) && (
        <section className="flex flex-col gap-3">
          <h2 className="text-heading">{t.discounts.limitTitle}</h2>
          {prices.discountLimits.map((limit) => (
            <DiscountLimitForm key={limit.role} limit={limit} onSaved={onChanged} />
          ))}
        </section>
      )}
      {maySave && (
        <>
          <ServiceForm
            key={item?.id ?? 'new'}
            item={item}
            others={prices.services}
            onSaved={() => {
              setEditing(undefined);
              onChanged();
            }}
            onCancel={() => setEditing(undefined)}
          />
          <section className="flex flex-col gap-3">
            <h2 className="text-heading">{words.gstinTitle}</h2>
            {prices.branches.map((branch) => (
              <GstinForm key={branch.id} branch={branch} onSaved={onChanged} />
            ))}
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-heading">{t.payments.upiTitle}</h2>
            {prices.branches.map((branch) => (
              <UpiIdForm key={branch.id} branch={branch} onSaved={onChanged} />
            ))}
          </section>
        </>
      )}
    </div>
  );
}
