import { useI18n } from '@clinickel/i18n/react';
import { DangerIcon, InfoIcon, WarningIcon } from './icons.tsx';

export type ClinicalTone = 'danger' | 'warning' | 'info';

const tones = {
  danger: { Icon: DangerIcon, style: 'bg-danger-soft text-danger' },
  warning: { Icon: WarningIcon, style: 'bg-warning-soft text-warning' },
  info: { Icon: InfoIcon, style: 'bg-info-soft text-info' },
};

/** A state shown as colour, icon and word together, so none of them has to carry it alone. */
export function ToneBadge({ tone, label }: { tone: ClinicalTone; label?: string }) {
  const words = useI18n().t.ui;
  const { Icon, style } = tones[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 ${style}`}>
      <Icon />
      {label ?? words.tone[tone]}
    </span>
  );
}
