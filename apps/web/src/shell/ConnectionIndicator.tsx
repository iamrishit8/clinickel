import { formatTime, type Messages } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, CheckIcon, Dialog, ToneBadge, type ClinicalTone } from '@clinickel/ui';
import type { Connection } from './connection.ts';

/** Absent when nothing is wrong: the clinical state colours are not for that. */
const tones: Partial<Record<Connection['status'], ClinicalTone>> = {
  faulty: 'warning',
  unreachable: 'danger',
};

function describe(connection: Connection, words: Messages['connection']) {
  switch (connection.status) {
    case 'checking':
      return words.checking;
    case 'connected':
      return words[connection.mode];
    case 'faulty':
      return connection.mode === 'hub' ? words.faultyHub : words.faultyCloud;
    case 'unreachable':
      return connection.network ? words.unreachable : words.noNetwork;
  }
}

export interface ConnectionIndicatorProps {
  connection: Connection;
  checkedAt: Date | undefined;
  onCheck: () => void;
}

/** Always in the header. A problem is also spelled out below it, on every screen. */
export function ConnectionIndicator({ connection, checkedAt, onCheck }: ConnectionIndicatorProps) {
  const { locale, t } = useI18n();
  const { short, title, detail } = describe(connection, t.connection);
  const tone = tones[connection.status];
  return (
    <Dialog
      title={title}
      description={detail}
      trigger={
        <Button variant="quiet" className="px-1" aria-label={`${short}. ${title}`}>
          {tone ? (
            <ToneBadge tone={tone} label={short} />
          ) : (
            <span className="inline-flex items-center gap-1 px-2 text-muted">
              {connection.status === 'connected' && <CheckIcon />}
              {short}
            </span>
          )}
        </Button>
      }
    >
      {checkedAt && (
        <p className="text-muted">{t.connection.lastChecked(formatTime(locale, checkedAt))}</p>
      )}
      <Button onClick={onCheck}>{t.connection.checkNow}</Button>
    </Dialog>
  );
}

export function ConnectionBanner({ connection }: { connection: Connection }) {
  const problem = connection.status === 'faulty' || connection.status === 'unreachable';
  const { t } = useI18n();
  const { title, detail } = describe(connection, t.connection);
  // The live region is always there, so a screen reader hears the problem appear and clear.
  return (
    <div role="status">
      {problem && (
        <p className="border-b border-danger bg-danger-soft px-4 py-2 text-danger">
          <strong>
            {title}
            {t.connection.fullStop}
          </strong>{' '}
          {detail}
        </p>
      )}
    </div>
  );
}
