import type { ReactNode } from 'react';
import { ToneBadge, type ClinicalTone } from './tone.tsx';

export interface TimelineItem {
  id: string;
  /** ISO 8601, for machines. */
  dateTime: string;
  /** The same moment as the reader should see it, already in their format. */
  time: string;
  title: string;
  detail?: ReactNode;
  status?: { tone: ClinicalTone; label: string };
}

export interface TimelineProps {
  /** Names the list for screen readers. */
  label: string;
  /** Shown in the order given; a patient's history is usually newest first. */
  items: readonly TimelineItem[];
}

export function Timeline({ label, items }: TimelineProps) {
  return (
    <ol aria-label={label} className="flex flex-col">
      {items.map((item) => (
        <li key={item.id} className="group relative flex gap-3 pb-4 last:pb-0">
          <span aria-hidden="true" className="flex w-3 shrink-0 flex-col items-center pt-1.5">
            <span className="size-2.5 rounded-full border-2 border-border-strong" />
            <span className="absolute top-5 bottom-0 w-px bg-border group-last:hidden" />
          </span>
          <div className="flex min-w-0 flex-col items-start gap-1">
            <time dateTime={item.dateTime} className="font-mono text-label text-muted uppercase">
              {item.time}
            </time>
            <p className="ck-user-text font-medium">{item.title}</p>
            {item.status && <ToneBadge {...item.status} />}
            {item.detail && <div className="ck-user-text text-muted">{item.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
