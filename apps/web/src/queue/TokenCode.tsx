/** The code a patient scans to follow their own token. */
import type { PublicSite, QueueEntry } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, QrCode } from '@clinickel/ui';
import { publicAddress, visitHref } from '../visit/links.ts';

export function TokenCode({ entry, site }: { entry: QueueEntry; site: PublicSite }) {
  const words = useI18n().t.door;
  if (site.url === null) return null;
  const address = publicAddress(site.url, visitHref(site.clinicId, entry.id));
  return (
    <Dialog
      title={words.tokenTitle(entry.number)}
      description={words.tokenScan}
      trigger={
        <Button variant="quiet" aria-label={words.tokenButtonNamed(entry.patient.fullName)}>
          {words.tokenButton}
        </Button>
      }
    >
      <div className="flex flex-col items-center gap-2">
        <QrCode value={address} label={words.qr} />
        <a className="break-all text-label underline" href={address} target="_blank">
          {address}
        </a>
      </div>
    </Dialog>
  );
}
