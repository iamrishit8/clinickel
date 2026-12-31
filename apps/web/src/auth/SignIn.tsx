/** A PIN for people who have used this computer, a code by text for everyone else. */
import {
  mobileNumber,
  type DevicePerson,
  type PinSignInResult,
  type RequestCodeResult,
  type VerifyCodeResult,
} from '@clinickel/contracts';
import { isLocale, localeInfo, locales } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, RadioGroup, TextField } from '@clinickel/ui';
import { useEffect, useState } from 'react';
import { post } from './api.ts';
import type { SessionControls } from './session.ts';
import { field, useSubmit } from './useSubmit.ts';

type Step =
  | { name: 'start' }
  | { name: 'code'; phone: string }
  | { name: 'clinic'; phone: string; code: string; clinics: { clinicId: string; name: string }[] }
  | { name: 'pin'; person: DevicePerson };

export function SignIn({
  people,
  reachable,
  controls,
}: {
  people: DevicePerson[];
  reachable: boolean;
  controls: SessionControls;
}) {
  const { locale, t, setLocale } = useI18n();
  const words = t.access;
  const [step, setStep] = useState<Step>({ name: 'start' });
  const { pending, error, submit, clear } = useSubmit();

  useEffect(() => {
    document.title = `${words.title} · Clinickel`;
  }, [words.title]);

  function go(next: Step) {
    clear();
    setStep(next);
  }

  async function verify(phone: string, code: string, clinicId?: string) {
    const result = await post<VerifyCodeResult>('/api/auth/verify', { phone, code, clinicId });
    if (result.status === 'signed_in') controls.signedIn(result.identity);
    else if (result.status === 'choose_clinic') {
      go({ name: 'clinic', phone, code, clinics: result.clinics });
    } else return result.status === 'wrong_code' ? words.wrongCode : words.expired;
  }

  const sendPhone = submit(async (form) => {
    const phone = mobileNumber.safeParse(field(form, 'phone'));
    if (!phone.success) return words.badPhone;
    const { status } = await post<RequestCodeResult>('/api/auth/code', { phone: phone.data });
    if (status === 'sent') go({ name: 'code', phone: phone.data });
    else return status === 'wait' ? words.wait : words.notSent;
  });

  const sendCode = (phone: string) =>
    submit(async (form) => {
      const code = field(form, 'code');
      return /^\d{6}$/.test(code) ? verify(phone, code) : words.badCode;
    });

  const sendPin = ({ clinicId, staffId }: DevicePerson) =>
    submit(async (form) => {
      const pin = field(form, 'pin');
      if (!/^\d{4,6}$/.test(pin)) return words.badPin;
      const result = await post<PinSignInResult>('/api/auth/pin', { clinicId, staffId, pin });
      if (result.status === 'signed_in') controls.signedIn(result.identity);
      else if (result.status === 'wrong_pin') return words.wrongPin;
      else return result.status === 'locked' ? words.pinLocked : words.pinUnavailable;
    });

  const form = 'flex flex-col gap-3';
  const primary = { type: 'submit', variant: 'primary', pending } as const;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-4">
      <p className="text-heading">Clinickel</p>
      <h1 className="text-title">{words.title}</h1>
      {!reachable && (
        <div role="status" className="flex flex-col items-start gap-2">
          <p>{words.unreachable}</p>
          <Button onClick={() => void controls.refresh()}>{words.retry}</Button>
        </div>
      )}

      {step.name === 'start' && people.length > 0 && (
        <section aria-label={words.quickSignIn} className="flex flex-col gap-2">
          <h2 className="text-heading">{words.quickSignIn}</h2>
          {people.map((person) => (
            <Button
              key={`${person.clinicId}.${person.staffId}`}
              className="h-auto! flex-col items-start! gap-0! py-2 text-left"
              onClick={() => go({ name: 'pin', person })}
            >
              {person.fullName}
              <span className="font-normal text-muted">{person.clinicName}</span>
            </Button>
          ))}
        </section>
      )}

      {step.name === 'start' && (
        <form key="phone" className={form} onSubmit={sendPhone} noValidate>
          <TextField
            label={words.phone}
            name="phone"
            type="tel"
            autoComplete="tel"
            required
            error={error}
          />
          <Button {...primary}>{words.sendCode}</Button>
        </form>
      )}

      {step.name === 'code' && (
        <form key="code" className={form} onSubmit={sendCode(step.phone)} noValidate>
          <p role="status">{words.codeSent(step.phone)}</p>
          <TextField
            label={words.code}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
            required
            error={error}
          />
          <Button {...primary}>{words.confirmCode}</Button>
          <Button variant="quiet" onClick={() => go({ name: 'start' })}>
            {words.otherNumber}
          </Button>
        </form>
      )}

      {step.name === 'clinic' && (
        <div className={form}>
          <h2 className="text-heading">{words.chooseClinic}</h2>
          {step.clinics.map((clinic) => (
            <form
              key={clinic.clinicId}
              className={form}
              onSubmit={submit(() => verify(step.phone, step.code, clinic.clinicId))}
            >
              <Button type="submit" disabled={pending}>
                {clinic.name}
              </Button>
            </form>
          ))}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          <Button variant="quiet" onClick={() => go({ name: 'start' })}>
            {words.otherNumber}
          </Button>
        </div>
      )}

      {step.name === 'pin' && (
        <form key="pin" className={form} onSubmit={sendPin(step.person)} noValidate>
          <TextField
            label={words.pinFor(step.person.fullName)}
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            autoFocus
            required
            error={error}
          />
          <Button {...primary}>{words.confirmCode}</Button>
          <Button variant="quiet" onClick={() => go({ name: 'start' })}>
            {words.back}
          </Button>
        </form>
      )}

      {step.name === 'start' && (
        <a className="inline-flex min-h-control items-center underline" href="#/connect">
          {t.connect.title}
        </a>
      )}

      <RadioGroup
        legend={t.preferences.language}
        options={locales.map((value) => ({ value, label: localeInfo[value].name, lang: value }))}
        value={locale}
        onChange={(value) => {
          if (isLocale(value)) setLocale(value);
        }}
      />
    </main>
  );
}
