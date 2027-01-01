/** The devices someone has signed in on, and signing one out from afar. */
import type { Identity, RegisteredDevice } from '@clinickel/contracts';
import { localeInfo } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog } from '@clinickel/ui';
import { useCallback, useEffect, useState } from 'react';
import { get } from './api.ts';
import type { SessionControls } from './session.ts';
import { useRepeatablePost } from './useRepeatablePost.ts';

export function Devices({
  identity,
  controls,
  heading: Heading = 'h3',
}: {
  identity: Identity;
  controls: SessionControls;
  /** The level that fits where the list is shown. */
  heading?: 'h2' | 'h3';
}) {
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
      <Heading className="font-medium">{words.devices}</Heading>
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
