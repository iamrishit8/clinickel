import { useI18n } from '@clinickel/i18n/react';
import { ToneBadge, type ClinicalTone } from '@clinickel/ui';
import type { ReactNode } from 'react';

export type CheckResult = 'passed' | 'failed' | 'unchecked';

const tones: Record<CheckResult, ClinicalTone> = {
  passed: 'info',
  failed: 'danger',
  unchecked: 'warning',
};

export function CheckRow({
  label,
  result,
  children,
}: {
  label: string;
  result: CheckResult;
  children?: ReactNode;
}) {
  const words = useI18n().t.connect;
  return (
    <li className="flex flex-col items-start gap-2 border-b border-border pb-3">
      <div className="flex w-full items-center justify-between gap-3">
        <span>{label}</span>
        <ToneBadge tone={tones[result]} label={words.results[result]} />
      </div>
      {children}
    </li>
  );
}
