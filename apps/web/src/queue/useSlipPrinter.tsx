/**
 * The printed token. It is drawn on the device from what the screen already holds, so it prints
 * with no internet. Only a number the hub has given can be printed. It carries a short name and
 * never a priority, as slips get dropped.
 */
import type { PublicSite } from '@clinickel/contracts';
import { screenName } from '@clinickel/core';
import { formatDateTime, isLocale, messages } from '@clinickel/i18n';
import { QrCode } from '@clinickel/ui';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { publicAddress, visitHref } from '../visit/links.ts';

export interface SlipToken {
  entryId: string;
  number: number;
  doctor: string;
  patientName: string;
  /** The patient's language. The slip is theirs to read. */
  language: string;
  /** When the token was given. */
  issuedAt: string;
  appointmentTime?: string | null;
}

function Slip({
  token,
  clinic,
  branch,
  site,
}: {
  token: SlipToken;
  clinic: string;
  branch: string;
  site: PublicSite | undefined;
}) {
  const locale = isLocale(token.language) ? token.language : 'en';
  const words = messages[locale].tokens.slip;
  const name = screenName(token.patientName);
  const address =
    site && site.url !== null
      ? publicAddress(site.url, visitHref(site.clinicId, token.entryId))
      : undefined;
  return (
    <div className="ck-slip" lang={locale}>
      <div className="ck-user-text mx-auto flex max-w-[72mm] flex-col items-center gap-1 p-2 text-center">
        <p className="font-medium">{clinic}</p>
        <p>{branch}</p>
        <p>{words.token}</p>
        <p className="font-mono text-display">{token.number}</p>
        {name && <p className="font-medium">{name}</p>}
        <p>{token.doctor}</p>
        <p>{formatDateTime(locale, new Date(token.issuedAt))}</p>
        {token.appointmentTime && <p>{words.booked(token.appointmentTime)}</p>}
        <p>{words.order}</p>
        {address && (
          <>
            <div className="w-[36mm]">
              <QrCode value={address} label={words.qr} />
            </div>
            <p>{words.follow}</p>
          </>
        )}
      </div>
    </div>
  );
}

export function useSlipPrinter(where: {
  clinic: string;
  branch: string;
  site: PublicSite | undefined;
}) {
  const [token, setToken] = useState<SlipToken>();
  useEffect(() => {
    if (!token) return;
    // Taken away again, so that printing the page itself does not print the last slip.
    const done = () => setToken(undefined);
    window.addEventListener('afterprint', done, { once: true });
    window.print();
    return () => window.removeEventListener('afterprint', done);
  }, [token]);
  return {
    // A copy each time, so that the same slip can be asked for twice.
    print: (wanted: SlipToken) => setToken({ ...wanted }),
    sheet: token ? createPortal(<Slip token={token} {...where} />, document.body) : null,
  };
}
