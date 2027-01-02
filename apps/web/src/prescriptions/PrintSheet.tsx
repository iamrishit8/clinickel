/**
 * The printed prescription, which the browser also saves as a PDF. It is drawn from the signed
 * record alone, so a reprint says what was signed, and it needs no internet. It is in English, the
 * language prescriptions are written in; the patient's own language is a later package (8.4).
 */
import type { SignedPrescription } from '@clinickel/contracts';
import { describeSalts } from '@clinickel/core';
import { formatDate, formatDateTime, formatNumber, messages } from '@clinickel/i18n';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ageText } from '../patients/describe.ts';
import { medicineName, takingInWords } from './describe.ts';

function Sheet({ one, logo }: { one: SignedPrescription; logo: string | null }) {
  const t = messages.en;
  const words = t.prescriptions.sheet;
  const { clinic, branches, doctor, patient } = one.sheet;
  const { items, advice } = one.prescription;
  return (
    <article className="ck-slip ck-user-text p-6" lang="en">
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
      <div className="flex justify-between gap-6 py-3">
        <p>
          {words.patient}: <span className="font-medium">{patient.name}</span> ·{' '}
          {t.patients.sexes[patient.sex]} · {ageText('en', t, patient, one.date)}
          {one.sheet.weight &&
            ` · ${words.weight(formatNumber('en', one.sheet.weight.kg), formatDate('en', one.sheet.weight.date))}`}
        </p>
        <p>
          {words.date}: {formatDate('en', one.date)}
        </p>
      </div>
      {items.length > 0 ? (
        <ol aria-label={words.medicines} className="flex flex-col gap-3">
          {items.map((line, index) => (
            <li key={line.id} className="break-inside-avoid">
              <p className="font-medium">
                {index + 1}. {medicineName(line)}
                {line.form && ` · ${t.medicines.forms[line.form]}`}
              </p>
              {line.brand && line.salts.length > 0 && <p>{describeSalts(line.salts)}</p>}
              <p>{takingInWords(t, line)}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t.prescriptions.signing.withdrawn}</p>
      )}
      {advice && (
        <p className="whitespace-pre-wrap pt-4">
          {words.advice}: {advice}
        </p>
      )}
      <footer className="flex break-inside-avoid flex-col gap-1 pt-6">
        <p className="self-end pt-10">
          <span className="inline-block min-w-48 border-t border-black pt-1 text-center">
            {words.signature}
          </span>
        </p>
        <p>{words.signedBy(doctor.name, formatDateTime('en', new Date(one.signedAt)))}</p>
        {one.version > 1 && <p>{words.replaces(String(one.version))}</p>}
        <p>{words.reference(one.id.slice(-8))}</p>
        {one.safety.source?.demonstration && <p>{t.prescriptions.safety.demonstration}</p>}
        {clinic.footer && <p className="whitespace-pre-line">{clinic.footer}</p>}
      </footer>
    </article>
  );
}

export function usePrescriptionPrinter(logo: string | null) {
  const [one, setOne] = useState<SignedPrescription>();
  useEffect(() => {
    if (!one) return;
    const title = document.title;
    // Browsers offer the title as the name of the PDF.
    document.title = `Prescription ${one.sheet.patient.name} ${one.date} v${String(one.version)}`;
    const done = () => setOne(undefined);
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
      document.title = title;
      window.removeEventListener('afterprint', done);
    };
  }, [one]);
  return {
    // A new object each time, so that the same one can be printed twice.
    print: (signed: SignedPrescription) => setOne({ ...signed }),
    sheet: one && createPortal(<Sheet one={one} logo={logo} />, document.body),
  };
}
