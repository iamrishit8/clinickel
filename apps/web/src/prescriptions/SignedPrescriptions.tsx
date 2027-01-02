/** What has been signed for this patient. Only a version that stands can be printed. */
import type { ClinicSetup, Prescriptions } from '@clinickel/contracts';
import { formatDate, formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { get } from '../auth/api.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { PrescriptionLines } from './PrescriptionLines.tsx';
import { usePrescriptionPrinter } from './PrintSheet.tsx';

const nothing = {};
const getSetup = (path: string) => get<ClinicSetup>(path);

export function SignedPrescriptions({ signed }: { signed: Prescriptions['signed'] }) {
  const { locale, t } = useI18n();
  const words = t.prescriptions.signing;
  // The logo is decoration, not part of the record, so today's is used.
  const { answer } = useAnswer(
    '/api/identity/setup',
    signed.length > 0 ? nothing : undefined,
    getSetup,
  );
  const { print, sheet } = usePrescriptionPrinter(answer?.letterhead?.logo ?? null);
  if (signed.length === 0) return null;
  const replaced = signed.filter((one) => !one.current);

  const entry = (one: Prescriptions['signed'][number]) => (
    <li key={one.id} className="flex flex-col items-start gap-2">
      <p className="ck-user-text font-medium">
        {[
          formatDate(locale, one.date),
          one.sheet.doctor.name,
          words.version(formatNumber(locale, one.version)),
          !one.current && words.replaced,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {one.prescription.items.length === 0 && <p>{words.withdrawn}</p>}
      <div className="flex w-full flex-col gap-2">
        <PrescriptionLines prescription={one.prescription} />
      </div>
      {one.current && (
        <Button
          aria-label={words.printNamed(
            formatDate(locale, one.date),
            formatNumber(locale, one.version),
          )}
          onClick={() => print(one)}
        >
          {words.print}
        </Button>
      )}
    </li>
  );

  return (
    <section aria-label={words.list} className="flex flex-col gap-2">
      <h3 className="font-medium">{words.list}</h3>
      <ul className="flex flex-col gap-4">{signed.filter((one) => one.current).map(entry)}</ul>
      {replaced.length > 0 && (
        <details>
          <summary className="min-h-control cursor-pointer content-center underline">
            {words.older}
          </summary>
          <ul className="flex flex-col gap-4">{replaced.map(entry)}</ul>
        </details>
      )}
      {sheet}
    </section>
  );
}
