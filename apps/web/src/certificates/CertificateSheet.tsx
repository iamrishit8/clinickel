/**
 * The printed certificate or letter, drawn from the issued record alone. In English, as these are
 * written. The code is left off where no address exists at which it could be checked.
 */
import type { Certificate } from '@clinickel/contracts';
import { restDays } from '@clinickel/core';
import { formatDate, formatDateTime, messages } from '@clinickel/i18n';
import { QrCode } from '@clinickel/ui';
import {
  SheetHeader,
  SheetPatient,
  SheetSignature,
  usePrintedSheet,
} from '../documents/PrintedSheet.tsx';

function Part({ title, text }: { title: string; text: string }) {
  if (!text) return null;
  return (
    <div className="break-inside-avoid">
      <p className="font-medium">{title}</p>
      <p className="whitespace-pre-wrap">{text}</p>
    </div>
  );
}

function Body({ one }: { one: Certificate }) {
  const words = messages.en.certificates.sheet;
  const { content, sheet } = one;
  const name = sheet.patient.name;
  const day = (date: string) => formatDate('en', date);
  switch (content.kind) {
    case 'medical':
      return (
        <>
          <p>{words.medical(name, content.illness)}</p>
          <p>
            {words.rest(
              day(content.restFrom),
              day(content.restTo),
              restDays(content.restFrom, content.restTo),
            )}
          </p>
          <Part title={words.remarks} text={content.remarks} />
        </>
      );
    case 'fitness':
      return (
        <>
          <p>{words.fitness(name, content.purpose, day(content.fitFrom))}</p>
          <Part title={words.findings} text={content.findings} />
          <Part title={words.remarks} text={content.remarks} />
        </>
      );
    case 'referral':
      return (
        <>
          {content.urgent && <p className="text-heading">{words.urgent}</p>}
          <p>
            {words.to}: <span className="font-medium">{content.to}</span>
          </p>
          <p>{words.respected}</p>
          <p>{words.referring}</p>
          <Part title={words.reason} text={content.reason} />
          <Part title={words.history} text={content.history} />
          <Part title={words.remarks} text={content.remarks} />
        </>
      );
  }
}

export function CertificatePage({
  one,
  logo,
  address,
  className = 'ck-slip',
}: {
  /** `ck-slip` prints it by itself; a pack of several gives its own. */
  className?: string;
  one: Certificate;
  logo: string | null;
  address: string | undefined;
}) {
  const words = messages.en.certificates.sheet;
  const { clinic, doctor } = one.sheet;
  return (
    <article className={`${className} ck-user-text p-6`} lang="en">
      <SheetHeader sheet={one.sheet} logo={logo} />
      <h1 className="pt-4 text-center text-heading">
        {messages.en.certificates.kinds[one.content.kind]}
      </h1>
      <SheetPatient sheet={one.sheet} date={one.date} />
      <div className="flex flex-col gap-3">
        <Body one={one} />
      </div>
      <footer className="flex break-inside-avoid flex-col gap-1 pt-6">
        <SheetSignature />
        <p>
          {messages.en.prescriptions.sheet.signedBy(
            doctor.name,
            formatDateTime('en', new Date(one.issuedAt)),
          )}
        </p>
        {address && (
          <div className="flex items-center gap-3 pt-2">
            <div className="w-[30mm] shrink-0">
              <QrCode value={address} label={words.qr} />
            </div>
            <div>
              <p>{words.scan}</p>
              <p className="break-all text-label">{address}</p>
            </div>
          </div>
        )}
        <p>{words.reference(one.id.slice(-8))}</p>
        {clinic.footer && <p className="whitespace-pre-line">{clinic.footer}</p>}
      </footer>
    </article>
  );
}

export function useCertificatePrinter(
  logo: string | null,
  address: (one: Certificate) => string | undefined,
) {
  return usePrintedSheet<Certificate>(
    (one) =>
      `${messages.en.certificates.kinds[one.content.kind]} ${one.sheet.patient.name} ${one.date}`,
    (one) => <CertificatePage one={one} logo={logo} address={address(one)} />,
  );
}
