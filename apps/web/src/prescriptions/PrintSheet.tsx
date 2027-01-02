/**
 * The printed prescription, which the browser also saves as a PDF. It is drawn from the signed
 * record alone, so a reprint says what was signed, and it needs no internet. It is in English, the
 * language prescriptions are written in; the patient's own language is a later package (8.4).
 */
import type { SignedPrescription } from '@clinickel/contracts';
import { describeSalts } from '@clinickel/core';
import { formatDate, formatDateTime, formatNumber, messages } from '@clinickel/i18n';
import {
  SheetHeader,
  SheetPatient,
  SheetSignature,
  usePrintedSheet,
} from '../documents/PrintedSheet.tsx';
import { medicineName, takingInWords } from './describe.ts';

export function PrescriptionPage({
  one,
  logo,
  className = 'ck-slip',
}: {
  one: SignedPrescription;
  logo: string | null;
  /** `ck-slip` prints it by itself; a pack of several gives its own. */
  className?: string;
}) {
  const t = messages.en;
  const words = t.prescriptions.sheet;
  const { clinic, doctor } = one.sheet;
  const { items, advice } = one.prescription;
  return (
    <article className={`${className} ck-user-text p-6`} lang="en">
      <SheetHeader sheet={one.sheet} logo={logo} />
      <SheetPatient
        sheet={one.sheet}
        date={one.date}
        extra={
          one.sheet.weight &&
          ` · ${words.weight(formatNumber('en', one.sheet.weight.kg), formatDate('en', one.sheet.weight.date))}`
        }
      />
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
        <SheetSignature />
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
  return usePrintedSheet<SignedPrescription>(
    (one) => `Prescription ${one.sheet.patient.name} ${one.date} v${String(one.version)}`,
    (one) => <PrescriptionPage one={one} logo={logo} />,
  );
}
