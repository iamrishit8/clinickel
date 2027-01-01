/** How the hub is doing: what is wrong first, then the facts it was judged by. */
import type { HeldChange, HubHealth } from '@clinickel/contracts';
import { hubWarnings } from '@clinickel/core';
import { formatDateTime, localeInfo } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { StatTile, WarningIcon } from '@clinickel/ui';

function Held({ held }: { held: HubHealth['held'] }) {
  const { locale, t } = useI18n();
  const words = t.hubScreen;
  const records: Record<string, string> = t.activity.records;
  const kinds: Record<string, string | undefined> = {
    memberships: records['staff'],
    patients: records['patient'],
    branches: records['branch'],
    clinics: records['clinic'],
    consent_events: records['consent'],
    opening_periods: records['opening_hours'],
    doctor_profiles: records['doctor_profile'],
    letterheads: records['letterhead'],
    sync_hubs: records['hub'],
  };
  const reasons: Record<string, string> = words.heldReasons;
  const why = ({ errorCode }: HeldChange) => reasons[errorCode] ?? words.heldReasons.other;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-danger">{words.held(held.count)}</p>
      <ul aria-label={words.heldList} className="flex flex-col gap-2">
        {held.changes.map((change, index) => (
          <li key={index} className="rounded-lg border border-border px-3 py-2">
            <p className="ck-user-text font-medium">
              {[kinds[change.table] ?? words.otherRecord, change.name].filter(Boolean).join(': ')}
            </p>
            <p>{why(change)}</p>
            <p className="text-muted">
              {words.heldSince(formatDateTime(locale, new Date(change.heldAt)))}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Health({ health }: { health: HubHealth }) {
  const { locale, t } = useI18n();
  const words = t.hubScreen;
  const { machine, held } = health;
  const at = (iso: string) => formatDateTime(locale, new Date(iso));
  const warnings = machine ? hubWarnings({ checkedAt: health.checkedAt, ...machine }) : [];
  const count = new Intl.NumberFormat(localeInfo[locale].formats, { maximumFractionDigits: 1 });

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">{words.checked(at(health.checkedAt))}</p>
      {warnings.length > 0 && (
        <ul className="flex flex-col gap-2">
          {warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-2 text-warning">
              <WarningIcon />
              {words.warnings[warning]}
            </li>
          ))}
        </ul>
      )}
      {held.count > 0 && <Held held={held} />}
      {machine && warnings.length === 0 && held.count === 0 && <p>{words.nothingWrong}</p>}
      {machine && !machine.update && <p className="text-muted">{words.updatesNotChecked}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {machine && (
          <>
            <StatTile
              label={words.lastBackup}
              value={
                !machine.backup.on
                  ? words.noBackups
                  : machine.backup.last
                    ? at(machine.backup.last.at)
                    : words.noneYet
              }
            />
            <StatTile
              label={words.lastSync}
              value={
                !machine.sync.on
                  ? words.notSetUp
                  : machine.sync.lastSyncedAt
                    ? at(machine.sync.lastSyncedAt)
                    : words.never
              }
            />
            {machine.sync.on && (
              <StatTile label={words.unsent} value={count.format(machine.sync.unsent)} />
            )}
            <StatTile
              label={words.freeSpace}
              value={
                machine.freeBytes === null
                  ? words.notChecked
                  : words.gigabytes(count.format(machine.freeBytes / 1024 ** 3))
              }
            />
          </>
        )}
        <StatTile label={words.version} value={health.version} />
      </div>
    </div>
  );
}
