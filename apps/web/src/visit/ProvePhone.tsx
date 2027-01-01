/** A code by text, so that a booking is only made in the name of a number its holder has. */
import type { RequestCodeResult, VisitVerifyResult } from '@clinickel/contracts';
import { mobileNumber } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { post } from '../auth/api.ts';

export interface Proved {
  phone: string;
  proof: string;
}

export function ProvePhone({
  clinicId,
  proved,
}: {
  clinicId: string;
  proved: (p: Proved) => void;
}) {
  const words = useI18n().t.visit;
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    try {
      if (!sent) {
        const { status } = await post<RequestCodeResult>('/api/public/code', { clinicId, phone });
        if (status === 'sent') setSent(true);
        else setError(status === 'wait' ? words.wait : words.notSent);
      } else {
        const body = { clinicId, phone, code };
        const result = await post<VisitVerifyResult>('/api/public/verify', body);
        if (result.status === 'verified') proved({ phone, proof: result.proof });
        else setError(result.status === 'wrong_code' ? words.wrongCode : words.expired);
      }
    } catch {
      setError(words.unreachable);
    }
    setPending(false);
  }

  const ready = sent ? /^\d{6}$/.test(code) : mobileNumber.safeParse(phone).success;

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
      <TextField
        label={words.phone}
        type="tel"
        autoComplete="tel"
        value={phone}
        readOnly={sent}
        onChange={(event) => setPhone(event.target.value)}
      />
      {sent && (
        <TextField
          label={words.code}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button type="submit" pending={pending} disabled={!ready}>
        {sent ? words.verify : words.sendCode}
      </Button>
      {sent && (
        <Button
          variant="quiet"
          onClick={() => {
            setSent(false);
            setCode('');
            setError(undefined);
          }}
        >
          {words.otherNumber}
        </Button>
      )}
    </form>
  );
}
