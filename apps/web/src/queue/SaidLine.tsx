/** What came of asking for a token, with its slip to print where a number was given. */
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import type { Said } from './useCheckIn.ts';
import type { SlipToken } from './useSlipPrinter.tsx';

export function SaidLine({
  said,
  print,
}: {
  said: Said | undefined;
  print: (token: SlipToken) => void;
}) {
  const words = useI18n().t.tokens;
  if (!said) return null;
  const { tone, text, token } = said;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p
        role={tone === 'refused' ? 'alert' : 'status'}
        className={`ck-user-text font-medium ${
          tone === 'refused' ? 'text-danger' : tone === 'kept' ? 'text-warning' : ''
        }`}
      >
        {text}
      </p>
      {token && <Button onClick={() => print(token)}>{words.print}</Button>}
    </div>
  );
}
