/** Who the bill is from, as it stood at issue. The logo and tagline are decoration, so today's. */
import type { BillSheet } from '@clinickel/contracts';
import { messages } from '@clinickel/i18n';

export interface Decoration {
  logo: string | null;
  tagline: string | null;
}

export function ClinicHead({
  sheet: { clinicName, branch, gstin },
  decoration,
  centred = false,
}: {
  sheet: BillSheet;
  decoration?: Decoration | undefined;
  centred?: boolean;
}) {
  return (
    <header
      className={
        centred
          ? 'flex flex-col items-center gap-1 border-b border-black pb-2 text-center'
          : 'flex items-start gap-3 border-b-2 border-black pb-3'
      }
    >
      {decoration?.logo && <img src={decoration.logo} alt="" className="max-h-16 max-w-32" />}
      <div>
        <p className="text-heading">{clinicName}</p>
        {decoration?.tagline && <p>{decoration.tagline}</p>}
        <p>
          {branch.name}: {branch.address}, {branch.city}, {branch.state} {branch.pinCode} ·{' '}
          {branch.phone}
        </p>
        {gstin && (
          <p>
            {messages.en.billing.paper.gstin}: {gstin}
          </p>
        )}
      </div>
    </header>
  );
}
