/** One branch's booking code on a page of its own, to print and put up at the door. */
import { useI18n } from '@clinickel/i18n/react';
import { Button, QrCode } from '@clinickel/ui';
import { get } from '../auth/api.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import type { Branch } from '../setup/useClinic.ts';
import { hrefFor } from '../shell/routes.ts';
import { bookingHref, publicAddress } from '../visit/links.ts';
import { useSite } from './useSite.ts';

const nothing = {};
const getClinic = (path: string) => get<{ name: string; branches: Branch[] }>(path);

export function DoorPoster({ branchId }: { branchId: string }) {
  const { t } = useI18n();
  const words = t.door;
  const { answer } = useAnswer('/api/identity/clinic', nothing, getClinic);
  const site = useSite();
  const branch = answer?.branches.find((one) => one.id === branchId);
  const address =
    site && site.url !== null
      ? publicAddress(site.url, bookingHref(site.clinicId, branchId))
      : undefined;

  return (
    <main className="mx-auto flex max-w-lg flex-col items-center gap-4 p-4 text-center print:text-black">
      {site?.url === null && <p role="alert">{words.unavailable}</p>}
      {answer && branch && address && (
        <>
          <h1 className="ck-user-text text-title">{answer.name}</h1>
          <p className="ck-user-text text-heading">{branch.name}</p>
          <p className="text-heading">{words.scan}</p>
          <QrCode value={address} label={words.qr} />
          <p className="break-all text-label">{address}</p>
          <div className="print:hidden">
            <Button onClick={() => window.print()}>{words.print}</Button>
          </div>
        </>
      )}
      <a className="underline print:hidden" href={hrefFor('queue')}>
        {words.back}
      </a>
    </main>
  );
}
