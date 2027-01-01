import { useOutbox } from '../device/outbox.ts';
/** The signed-in person: their PIN, the owner's lock, the clinic's devices and signing out. */
import type {
  Identity,
  SecondFactorResult,
  SecondFactorSetup,
  SetPinResult,
} from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, PersonIcon, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { post } from './api.ts';
import { Devices } from './Devices.tsx';
import type { SessionControls } from './session.ts';
import { field, useSubmit } from './useSubmit.ts';

interface PartProps {
  identity: Identity;
  controls: SessionControls;
}

function PinForm({ identity }: { identity: Identity }) {
  const words = useI18n().t.access;
  const { pending, error, submit } = useSubmit();
  const [saved, setSaved] = useState(false);
  if (identity.method === 'pin') return <p className="text-muted">{words.pinNeedsCode}</p>;
  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      onSubmit={submit(async (form) => {
        setSaved(false);
        const pin = field(form, 'pin');
        if (!/^\d{4,6}$/.test(pin)) return words.badPin;
        const { status } = await post<SetPinResult>('/api/auth/set-pin', { pin });
        if (status === 'saved') setSaved(true);
        else return status === 'too_simple' ? words.pinTooSimple : words.pinNeedsCode;
      })}
    >
      <TextField
        label={words.yourPin}
        hint={words.pinHint}
        name="pin"
        type="password"
        inputMode="numeric"
        autoComplete="new-password"
        maxLength={6}
        error={error}
      />
      <Button type="submit" pending={pending}>
        {words.savePin}
      </Button>
      <p role="status">{saved && words.pinSaved}</p>
    </form>
  );
}

function OwnerLock({ identity, controls }: PartProps) {
  const words = useI18n().t.access;
  const { pending, error, submit } = useSubmit();
  const [setup, setSetup] = useState<SecondFactorSetup>();
  const state = identity.secondFactor;

  if (state === 'done') return <p>{words.secondFactorDone}</p>;
  if (state === 'sign_in_again') return <p>{words.secondFactorSignIn}</p>;
  return (
    <div className="flex flex-col gap-2">
      <p>{state === 'set_up' ? words.secondFactorSetUp : words.secondFactorEnter}</p>
      {state === 'set_up' && !setup && (
        <form
          className="flex flex-col gap-2"
          onSubmit={submit(async () => {
            setSetup(await post<SecondFactorSetup>('/api/auth/second-factor/set-up', {}));
          })}
        >
          <Button type="submit" pending={pending}>
            {words.showKey}
          </Button>
        </form>
      )}
      {setup && (
        <p className="flex flex-col gap-1">
          <span className="text-muted">{words.key}</span>
          <code data-testid="authenticator-key" className="break-all font-mono">
            {setup.secret.match(/.{1,4}/g)?.join(' ')}
          </code>
          <a className="underline" href={setup.uri}>
            {words.openAuthenticator}
          </a>
        </p>
      )}
      {(state === 'enter' || setup) && (
        <form
          className="flex flex-col gap-2"
          noValidate
          onSubmit={submit(async (form) => {
            const code = field(form, 'code');
            if (!/^\d{6}$/.test(code)) return words.wrongAuthenticatorCode;
            const result = await post<SecondFactorResult>('/api/auth/second-factor/enter', {
              code,
            });
            if (result.status === 'done') controls.signedIn(result.identity);
            else {
              return result.status === 'locked' ? words.codeLocked : words.wrongAuthenticatorCode;
            }
          })}
        >
          <TextField
            label={words.authenticatorCode}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            error={error}
          />
          <Button type="submit" variant="primary" pending={pending}>
            {words.unlock}
          </Button>
        </form>
      )}
    </div>
  );
}

/** Said before someone leaves a device that still holds their entries. */
function Unsent() {
  const { t } = useI18n();
  const { entries, notes } = useOutbox();
  const count = entries.length + notes.length;
  return count > 0 ? <p className="text-warning">{t.device.signOutNote(count)}</p> : null;
}

export function AccountDialog({
  identity,
  controls,
  open,
  onOpenChange,
}: PartProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useI18n();
  const words = t.access;
  const owner = identity.roles.includes('owner');
  return (
    <Dialog
      title={identity.fullName}
      description={`${identity.clinicName} · ${identity.roles.map((role) => t.roles[role]).join(', ')}`}
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <Button variant="quiet" className="px-2" aria-label={t.shell.account(identity.fullName)}>
          <PersonIcon />
        </Button>
      }
    >
      {owner && (
        <section className="flex flex-col gap-2">
          <h3 className="font-medium">{words.secondFactor}</h3>
          <OwnerLock identity={identity} controls={controls} />
        </section>
      )}
      <PinForm identity={identity} />
      {identity.secondFactor === 'done' && <Devices identity={identity} controls={controls} />}
      <Unsent />
      <Button onClick={() => void controls.signOut(false)}>{words.switchPerson}</Button>
      <Button variant="quiet" onClick={() => void controls.signOut(true)}>
        {words.signOut}
      </Button>
    </Dialog>
  );
}
