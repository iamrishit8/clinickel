import { Button, CheckIcon, Dialog, ToneBadge, type ClinicalTone } from '@clinickel/ui';
import type { Connection } from './connection.ts';

interface Description {
  /** Absent when nothing is wrong: the clinical state colours are not for that. */
  tone?: ClinicalTone;
  /** Short enough for a phone header. */
  short: string;
  title: string;
  detail: string;
}

const serverName = { hub: 'clinic hub', cloud: 'server' };
const UNSENT = 'Do not rely on anything being saved until it reconnects.';

function describe(connection: Connection): Description {
  switch (connection.status) {
    case 'checking':
      return {
        short: 'Checking',
        title: 'Checking the connection',
        detail: 'Waiting for the first answer.',
      };
    case 'connected':
      return {
        short: 'Connected',
        title: `Connected to the ${serverName[connection.mode]}`,
        detail:
          connection.mode === 'hub'
            ? 'The hub and its database are working. The internet connection is not checked.'
            : 'The server and its database are working.',
      };
    case 'faulty':
      return {
        tone: 'warning',
        short: 'Fault',
        title: `The ${serverName[connection.mode]} has a problem`,
        detail: `It answers, but is not fully working. ${UNSENT}`,
      };
    case 'unreachable':
      return connection.network
        ? {
            tone: 'danger',
            short: 'No connection',
            title: 'Cannot reach Clinickel',
            detail: `Check that the clinic computer is switched on. ${UNSENT}`,
          }
        : {
            tone: 'danger',
            short: 'No network',
            title: 'This device has no network',
            detail: `Join the clinic Wi-Fi. ${UNSENT}`,
          };
  }
}

export interface ConnectionIndicatorProps {
  connection: Connection;
  checkedAt: Date | undefined;
  onCheck: () => void;
}

/** Always in the header. A problem is also spelled out below it, on every screen. */
export function ConnectionIndicator({ connection, checkedAt, onCheck }: ConnectionIndicatorProps) {
  const { tone, short, title, detail } = describe(connection);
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
        <p className="text-muted">Last checked at {checkedAt.toLocaleTimeString('en-IN')}.</p>
      )}
      <Button onClick={onCheck}>Check now</Button>
    </Dialog>
  );
}

export function ConnectionBanner({ connection }: { connection: Connection }) {
  const problem = connection.status === 'faulty' || connection.status === 'unreachable';
  const { title, detail } = describe(connection);
  // The live region is always there, so a screen reader hears the problem appear and clear.
  return (
    <div role="status">
      {problem && (
        <p className="border-b border-danger bg-danger-soft px-4 py-2 text-danger">
          <strong>{title}.</strong> {detail}
        </p>
      )}
    </div>
  );
}
