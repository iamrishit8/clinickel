import { useOutbox } from '../device/outbox.ts';
/** The signed-in person: their PIN, the owner's lock, the clinic's devices and signing out. */
import type {
  Identity,
  RegisteredDevice,
  SecondFactorResult,
  SecondFactorSetup,
  SetPinResult,
} from '@clinickel/contracts';
import { localeInfo } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, Dialog, PersonIcon, TextField } from '@clinickel/ui';
import { useCallback, useEffect, useState } from 'react';
import { get, post } from './api.ts';
import type { SessionControls } from './session.ts';
import { useRepeatablePost } from './useRepeatablePost.ts';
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

function Devices({ identity, controls }: PartProps) {
  const { locale, t } = useI18n();
  const words = t.access;
  const [devices, setDevices] = useState<RegisteredDevice[]>();
  const [failed, setFailed] = useState(false);
  const send = useRepeatablePost();

  const load = useCallback(async () => {
    try {
      setDevices(await get<RegisteredDevice[]>('/api/identity/devices'));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(deviceId: string) {
    try {
      await send('/api/identity/revoke-device', { deviceId });
      // This one: find out at once that we are signed out.
      if (deviceId === identity.deviceId) await controls.refresh();
      else await load();
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">{words.devices}</h3>
      {failed && <p role="status">{words.devicesFailed}</p>}
      <ul className="flex flex-col gap-2">
        {devices?.map((device) => (
          <li key={device.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {device.name}
              {device.id === identity.deviceId && ` · ${words.thisDevice}`}
              <span className="block text-muted">
                {words.lastUsed(
                  new Date(device.lastSeenAt).toLocaleString(localeInfo[locale].formats),
                )}
              </span>
            </span>
            <ConfirmDialog
              title={words.signOutDevice}
              description={words.signOutDeviceAsk(device.name)}
              confirmLabel={words.signOutDevice}
              destructive
              trigger={<Button>{words.signOutDevice}</Button>}
              onConfirm={() => void revoke(device.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Said before someone leaves a device that still holds their entries. */
function Unsent() {
  const { t } = useI18n();
  const count = useOutbox().entries.length;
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
