/**
 * A patient's phone on the screen, for trying WhatsApp with no account (demo data only). It is
 * the patient's side, so nobody is signed in.
 */
import {
  MAX_PHONE_FILE_BYTES,
  mobileNumber,
  PHONE_FILE_TYPES,
  PHONE_STATES,
  SAMPLE_KINDS,
  type SimPhoneState,
  type SimSampleKind,
  type SimSampled,
} from '@clinickel/contracts';
import { formatDateTime, formatNumber, plural } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Checkbox, SelectField, TextField } from '@clinickel/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { post } from '../auth/api.ts';
import { Bubble } from './Bubble.tsx';
import { BASE, usePhone } from './usePhone.ts';

const asBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unreadable file'));
    // A data URL is `data:type;base64,` and then the bytes.
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''));
    reader.readAsDataURL(file);
  });

export default function PhoneSimulator() {
  const { t, locale } = useI18n();
  const words = t.patientPhone;
  const [picked, setPicked] = useState<string>();
  const { phones, current, chat, link, refresh } = usePhone(picked);
  const [draft, setDraft] = useState('');
  const [other, setOther] = useState('');
  const [otherBad, setOtherBad] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const count = chat?.messages.length;

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [current, count]);

  /** Does one thing at the clinic computer, then asks again. Returns whether it was done. */
  async function act(path: string, body: object) {
    setBusy(true);
    setNotice(undefined);
    try {
      const answer = await post<Partial<SimSampled>>(`${BASE}${path}`, body);
      if (answer.outcome === 'sent') setNotice(words.sent);
      if (answer.outcome === 'window_closed') setNotice(words.windowClosed);
      if (answer.outcome === 'unreachable') setNotice(words.notSent);
      return true;
    } catch {
      setNotice(words.failed);
      return false;
    } finally {
      setBusy(false);
      refresh();
    }
  }

  const send = (action: object) => act('/send', { phone: current, action });

  async function sendDraft(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    // Kept in the box unless it went.
    if (text && (await send({ type: 'text', text }))) setDraft('');
  }

  async function attach(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (
      !PHONE_FILE_TYPES.some((type) => type === file.type) ||
      file.size > MAX_PHONE_FILE_BYTES ||
      file.size === 0
    ) {
      setNotice(words.badFile);
      return;
    }
    await send({ type: 'file', name: file.name, mediaType: file.type, data: await asBase64(file) });
  }

  function openOther(event: FormEvent) {
    event.preventDefault();
    const parsed = mobileNumber.safeParse(other);
    setOtherBad(!parsed.success);
    if (!parsed.success) return;
    setPicked(parsed.data);
    setOther('');
  }

  const known = phones?.phones ?? [];
  const listed =
    current && !known.some((one) => one.phone === current)
      ? [...known, { phone: current, label: null, unread: 0 }]
      : known;
  const noWhatsApp = chat?.phoneState === 'no_whatsapp';

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <h1 className="text-title">{words.title}</h1>
      <p className="max-w-prose text-muted">{words.about}</p>
      {link === 'unreachable' && (
        <p role="alert" className="rounded-md border border-danger bg-danger-soft p-3 text-danger">
          {words.unreachable}
        </p>
      )}
      {link === 'absent' ? (
        <p role="status">{words.onlyDemo}</p>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <section aria-labelledby="controls" className="flex flex-col gap-3">
            <h2 id="controls" className="text-heading">
              {words.controls}
            </h2>
            <SelectField
              label={words.whose}
              value={current ?? ''}
              onChange={(event) => setPicked(event.target.value)}
              options={listed.map((one) => ({
                value: one.phone,
                label: [
                  one.label,
                  one.phone,
                  one.unread > 0 && words.unread(formatNumber(locale, one.unread)),
                ]
                  .filter(Boolean)
                  .join(' · '),
              }))}
            />
            <form onSubmit={openOther} className="flex items-end gap-2">
              <div className="min-w-0 grow">
                <TextField
                  label={words.otherNumber}
                  inputMode="tel"
                  value={other}
                  error={otherBad ? words.badNumber : undefined}
                  onChange={(event) => setOther(event.target.value)}
                />
              </div>
              <Button type="submit">{words.open}</Button>
            </form>
            <SelectField
              label={words.state}
              value={chat?.phoneState ?? 'online'}
              disabled={!chat}
              onChange={(event) =>
                void act('/phone-state', {
                  phone: current,
                  state: event.target.value as SimPhoneState,
                })
              }
              options={PHONE_STATES.map((state) => ({ value: state, label: words.states[state] }))}
            />
            <Checkbox
              label={words.clinicOffline}
              checked={phones?.clinicOffline ?? false}
              disabled={!phones}
              onChange={(event) => void act('/clinic', { offline: event.target.checked })}
            />
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-1 font-medium">{words.sample}</legend>
              {SAMPLE_KINDS.map((kind: SimSampleKind) => (
                <Button
                  key={kind}
                  disabled={!chat || busy}
                  onClick={() => void act('/sample', { phone: current, kind })}
                >
                  {words.samples[kind]}
                </Button>
              ))}
            </fieldset>
            <p role="status">{notice}</p>
            {chat && (
              <p className="text-muted">
                {chat.windowOpenUntil
                  ? words.openUntil(formatDateTime(locale, new Date(chat.windowOpenUntil)))
                  : words.templatesOnly}
              </p>
            )}
          </section>
          <section
            aria-labelledby="chat-name"
            className="flex h-[70dvh] min-h-96 flex-col overflow-hidden rounded-[2rem] border-4 border-border-strong bg-page"
          >
            <header className="flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-3">
              <h2 id="chat-name" className="ck-user-text font-semibold">
                {phones?.clinicName}
              </h2>
              {chat?.phoneState === 'offline' && (
                <span className="text-muted">{words.noSignal}</span>
              )}
            </header>
            <div
              role="log"
              aria-label={words.conversation}
              tabIndex={0}
              className="flex grow flex-col overflow-y-auto overscroll-contain p-3"
            >
              {chat && chat.messages.length === 0 && <p className="text-muted">{words.empty}</p>}
              <ul className="flex flex-col gap-3">
                {chat?.messages.map((message) => (
                  <Bubble
                    key={message.id}
                    message={message}
                    onTap={(choiceId) =>
                      void send({ type: 'tap', messageId: message.id, choiceId })
                    }
                  />
                ))}
              </ul>
              <div ref={end} />
            </div>
            <footer className="flex flex-col gap-2 border-t border-border bg-surface p-3">
              {chat && chat.waiting > 0 && (
                <p className="text-muted">{plural(locale, chat.waiting, words.waiting)}</p>
              )}
              {noWhatsApp ? (
                <p>{words.noWhatsApp}</p>
              ) : (
                <>
                  <form
                    onSubmit={(event) => void sendDraft(event)}
                    className="flex items-end gap-2"
                  >
                    <div className="min-w-0 grow">
                      <TextField
                        label={words.message}
                        value={draft}
                        maxLength={4096}
                        autoComplete="off"
                        onChange={(event) => setDraft(event.target.value)}
                      />
                    </div>
                    <Button type="submit" variant="primary" disabled={!chat} pending={busy}>
                      {words.send}
                    </Button>
                  </form>
                  <label className="flex flex-col gap-1 text-muted">
                    {words.attach}
                    <input
                      type="file"
                      accept={PHONE_FILE_TYPES.join(',')}
                      disabled={!chat || busy}
                      onChange={(event) => void attach(event.target)}
                    />
                  </label>
                </>
              )}
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
