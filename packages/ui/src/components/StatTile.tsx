import { useI18n } from '@clinickel/i18n/react';
import { cx } from './cx.ts';
import { ArrowDownIcon, ArrowUpIcon } from './icons.tsx';

export interface StatTileProps {
  label: string;
  /** Already formatted. `null` means it could not be worked out, which is not the same as zero. */
  value: string | null;
  change?: {
    /** The whole comparison in words, such as "Up 4 from yesterday". */
    text: string;
    direction: 'up' | 'down' | 'same';
    /** Whether this movement is bad news: more dues is, more patients is not. */
    concern?: boolean;
  };
  /** Qualifies the figure, such as "Excludes bills not yet synced". */
  note?: string;
}

export function StatTile({ label, value, change, note }: StatTileProps) {
  const words = useI18n().t.ui;
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4"
    >
      <p className="text-muted">{label}</p>
      {value === null ? (
        <p className="text-heading text-muted">{words.notAvailable}</p>
      ) : (
        <p className="text-title font-normal">{value}</p>
      )}
      {change && value !== null && (
        <p className={cx('flex items-center gap-1', change.concern ? 'text-danger' : 'text-muted')}>
          {change.direction === 'up' && <ArrowUpIcon />}
          {change.direction === 'down' && <ArrowDownIcon />}
          {change.text}
        </p>
      )}
      {note && <p className="text-muted">{note}</p>}
    </div>
  );
}
