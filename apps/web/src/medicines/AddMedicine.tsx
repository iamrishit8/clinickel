/** A medicine the catalogue does not have, added to the clinic's own list. */
import {
  MAX_MEDICINE_NAME,
  MAX_SALTS,
  MAX_STRENGTH,
  MEDICINE_FORMS,
  type MedicineForm,
} from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, SelectField, TextField, useToast } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';

const blank = () => ({ name: '', strength: '' });

function AddForm({ onAdded }: { onAdded: () => void }) {
  const { t } = useI18n();
  const words = t.medicines;
  const send = useRepeatablePost();
  const toast = useToast();
  const [brand, setBrand] = useState('');
  const [salts, setSalts] = useState([blank()]);
  const [form, setForm] = useState<MedicineForm | ''>('');
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const named = (salt: { name: string }) => salt.name.trim().length >= 2;

  function change(at: number, part: Partial<ReturnType<typeof blank>>) {
    setSalts((now) => now.map((salt, i) => (i === at ? { ...salt, ...part } : salt)));
    setError(undefined);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setTried(true);
    if (!form || !salts.every(named)) return;
    setPending(true);
    setError(undefined);
    try {
      await send('/api/medicines/add', { brand, salts, form });
      toast.show({ tone: 'success', title: words.added });
      onAdded();
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict'
            ? words.already
            : t.access.failed,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void save(event)} noValidate>
      <TextField
        label={words.brand}
        hint={words.brandHint}
        autoComplete="off"
        maxLength={MAX_MEDICINE_NAME}
        value={brand}
        onChange={(event) => {
          setBrand(event.target.value);
          setError(undefined);
        }}
      />
      {salts.map((salt, at) => (
        // Rows are only ever added at the end.
        <div key={at} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-2">
          <TextField
            label={words.salt(at + 1)}
            autoComplete="off"
            required
            maxLength={MAX_MEDICINE_NAME}
            value={salt.name}
            {...(tried && !named(salt) && { error: words.needSalt })}
            onChange={(event) => change(at, { name: event.target.value })}
          />
          <TextField
            label={words.strength(at + 1)}
            autoComplete="off"
            placeholder={words.strengthExample}
            maxLength={MAX_STRENGTH}
            value={salt.strength}
            onChange={(event) => change(at, { strength: event.target.value })}
          />
        </div>
      ))}
      {salts.length < MAX_SALTS && (
        <Button variant="quiet" onClick={() => setSalts((now) => [...now, blank()])}>
          {words.addSalt}
        </Button>
      )}
      <SelectField
        label={words.form}
        required
        value={form}
        options={[
          { value: '', label: words.chooseForm },
          ...MEDICINE_FORMS.map((value) => ({ value, label: words.forms[value] })),
        ]}
        {...(tried && !form && { error: words.needForm })}
        onChange={(event) => {
          setForm(event.target.value as MedicineForm | '');
          setError(undefined);
        }}
      />
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending}>
        {words.save}
      </Button>
    </form>
  );
}

export function AddMedicine({ onAdded }: { onAdded: () => void }) {
  const words = useI18n().t.medicines;
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={words.add}
      description={words.addHelp}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button>{words.add}</Button>}
    >
      <AddForm
        onAdded={() => {
          setOpen(false);
          onAdded();
        }}
      />
    </Dialog>
  );
}
