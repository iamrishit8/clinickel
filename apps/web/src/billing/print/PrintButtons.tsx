import type { Bill } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import type { Printing } from './useBillPrinter.tsx';

export function PrintButtons({
  bill,
  onPrint,
}: {
  bill: Bill;
  onPrint: (printing: Printing) => void;
}) {
  const words = useI18n().t.billing.print;
  const choices = [
    [words.a4, 'a4', 'bill'],
    [words.receipt, 'receipt', 'bill'],
    ...(bill.creditNote
      ? ([
          [words.creditNoteA4, 'a4', 'credit-note'],
          [words.creditNoteReceipt, 'receipt', 'credit-note'],
        ] as const)
      : []),
  ] as const;
  return (
    <div className="flex flex-wrap gap-2">
      {choices.map(([label, paper, of]) => (
        <Button key={label} onClick={() => onPrint({ bill, paper, of })}>
          {label}
        </Button>
      ))}
    </div>
  );
}
