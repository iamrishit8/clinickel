/** The code a new device scans to reach this hub. It holds an address only, never a way in. */
import type { HubHealth } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { QrCode, SelectField } from '@clinickel/ui';
import { useState } from 'react';

type Offer = NonNullable<HubHealth['machine']>['pairing'];

export function Pairing({ offer }: { offer: Offer }) {
  const words = useI18n().t.hubScreen;
  const [chosen, setChosen] = useState<string>();
  if (!offer) return <p>{words.noPairing}</p>;
  // The addresses follow the computer's network, so a chosen one can go away.
  const address = offer.addresses.find((one) => one === chosen) ?? offer.addresses[0];
  if (!address) return <p className="text-warning">{words.noNetwork}</p>;
  return (
    <div className="flex flex-col items-start gap-3">
      <p>{words.scan}</p>
      <QrCode value={address} label={words.qrLabel} />
      {offer.addresses.length > 1 && (
        <SelectField
          label={words.address}
          value={address}
          options={offer.addresses.map((value) => ({ value, label: new URL(value).host }))}
          onChange={(event) => setChosen(event.target.value)}
        />
      )}
      <p>
        {words.orType} <span className="break-all font-mono">{address}</span>
      </p>
      <p className="text-muted">{words.then}</p>
      <p>{words.fingerprint}</p>
      {/* Spaces, so a line never breaks inside a pair that someone is comparing. */}
      <p className="font-mono">{offer.fingerprint.replaceAll(':', ' ')}</p>
    </div>
  );
}
