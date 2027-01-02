/**
 * Prints a bill or its credit note, on A4 or on receipt paper. It is drawn from what the screen
 * already holds, so it prints with the hub out of reach. In English, like other documents.
 */
import type { Bill, ClinicSetup } from '@clinickel/contracts';
import { formatDate, formatDateTime, messages } from '@clinickel/i18n';
import { get } from '../../auth/api.ts';
import { usePrintedSheet } from '../../documents/PrintedSheet.tsx';
import { useAnswer } from '../../patients/useAnswer.ts';
import { BillPaper } from './BillPaper.tsx';
import type { Decoration } from './ClinicHead.tsx';
import { Receipt } from './Receipt.tsx';
import { Settlement } from './Settlement.tsx';

export interface Printing {
  bill: Bill;
  paper: 'a4' | 'receipt';
  of: 'bill' | 'credit-note';
}

const getSetup = (path: string) => get<ClinicSetup>(path);
const nothing = {};

function draw({ bill, paper, of }: Printing, decoration: Decoration | undefined) {
  const words = messages.en.billing;
  const note = of === 'credit-note' ? bill.creditNote : null;
  const Layout = paper === 'a4' ? BillPaper : Receipt;
  return (
    <div className={`ck-slip ${paper === 'a4' ? 'ck-a4' : 'ck-receipt'}`}>
      <Layout
        sheet={bill.sheet}
        decoration={decoration}
        title={note ? words.paper.creditNote : words.documents[bill.document]}
        number={note ? note.number : bill.number}
        date={formatDateTime('en', new Date(note ? note.issuedAt : bill.issuedAt))}
        lines={bill.lines}
      >
        {note ? (
          <p className="pt-2">{words.paper.against(bill.number, formatDate('en', bill.date))}</p>
        ) : (
          <Settlement bill={bill} />
        )}
      </Layout>
    </div>
  );
}

/** `wanted`: whether there is any bill to print, so that the letterhead is worth asking for. */
export function useBillPrinter(wanted: boolean) {
  const setup = useAnswer('/api/identity/setup', wanted ? nothing : undefined, getSetup);
  const decoration = setup.answer?.letterhead ?? undefined;
  return usePrintedSheet<Printing>(
    ({ bill, of }) => {
      const number = of === 'credit-note' ? bill.creditNote?.number : bill.number;
      return `${number ?? bill.number} ${bill.sheet.patientName}`;
    },
    (printing) => draw(printing, decoration),
  );
}
