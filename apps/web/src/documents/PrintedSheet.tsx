/**
 * What every printed clinical document shares: the letterhead and patient as signed, and the way
 * to hand a sheet to the browser, which also saves it as a PDF. It needs no internet.
 */
import type { CertificateSheet } from '@clinickel/contracts';
import { formatDate, messages } from '@clinickel/i18n';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ageText } from '../patients/describe.ts';

export function SheetHeader({ sheet, logo }: { sheet: CertificateSheet; logo: string | null }) {
  const words = messages.en.prescriptions.sheet;
  const { clinic, branches, doctor } = sheet;
  return (
    <>
      <header className="flex justify-between gap-6 border-b-2 border-black pb-3">
        <div className="flex items-start gap-3">
          {logo && <img src={logo} alt="" className="max-h-16 max-w-32" />}
          <div>
            <p className="text-heading">{clinic.name}</p>
            {clinic.tagline && <p>{clinic.tagline}</p>}
          </div>
        </div>
        <div className="text-right">
          <p className="font-medium">{doctor.name}</p>
          {doctor.qualifications && <p>{doctor.qualifications}</p>}
          <p>{words.registration(doctor.registrationNumber)}</p>
        </div>
      </header>
      <ul className="border-b border-black py-2">
        {branches.map((branch) => (
          <li key={branch.name}>
            {branch.address}, {branch.city}, {branch.state} {branch.pinCode} · {branch.phone}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Name, sex and age on the day the document is of, and the date. `extra` follows the age. */
export function SheetPatient({
  sheet: { patient },
  date,
  extra,
}: {
  sheet: CertificateSheet;
  date: string;
  extra?: ReactNode;
}) {
  const t = messages.en;
  const words = t.prescriptions.sheet;
  return (
    <div className="flex justify-between gap-6 py-3">
      <p>
        {words.patient}: <span className="font-medium">{patient.name}</span> ·{' '}
        {t.patients.sexes[patient.sex]} · {ageText('en', t, patient, date)}
        {extra}
      </p>
      <p>
        {words.date}: {formatDate('en', date)}
      </p>
    </div>
  );
}

export function SheetSignature() {
  return (
    <p className="self-end pt-10">
      <span className="inline-block min-w-48 border-t border-black pt-1 text-center">
        {messages.en.prescriptions.sheet.signature}
      </span>
    </p>
  );
}

/** `title` is what browsers offer as the name of the PDF. */
export function usePrintedSheet<Document>(
  title: (one: Document) => string,
  draw: (one: Document) => ReactNode,
) {
  const [held, setHeld] = useState<{ one: Document; title: string }>();
  useEffect(() => {
    if (!held) return;
    const before = document.title;
    document.title = held.title;
    const done = () => setHeld(undefined);
    window.addEventListener('afterprint', done, { once: true });
    let stale = false;
    // The logo must be drawn before the page is taken.
    const pictures = [...document.querySelectorAll<HTMLImageElement>('body > .ck-slip img')];
    void Promise.all(pictures.map((picture) => picture.decode().catch(() => undefined))).then(
      () => {
        if (!stale) window.print();
      },
    );
    return () => {
      stale = true;
      document.title = before;
      window.removeEventListener('afterprint', done);
    };
  }, [held]);
  return {
    // A new object each time, so that the same one can be printed twice.
    print: (one: Document) => setHeld({ one, title: title(one) }),
    sheet: held && createPortal(draw(held.one), document.body),
  };
}
