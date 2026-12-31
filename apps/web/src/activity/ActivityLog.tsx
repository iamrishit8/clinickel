import type { AuditEntry } from '@clinickel/contracts';
import { formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, SelectField, TextField, type DataState } from '@clinickel/ui';
import { useState } from 'react';
import { EntryDetails, wordFor } from './EntryDetails.tsx';
import { TamperCheck } from './TamperCheck.tsx';
import { useAuditLog, type Filter } from './useAuditLog.ts';

function Entry({
  entry,
  names,
  onHistory,
}: {
  entry: AuditEntry;
  names: Record<string, string>;
  onHistory: (entityId: string, name: string) => void;
}) {
  const { locale, t } = useI18n();
  const words = t.activity;
  const who =
    entry.actorKind === 'system' ? words.automatic : (entry.actorName ?? words.unknownPerson);
  const record = wordFor(words.records, entry.entityType);
  const name = entry.entityName;
  return (
    <li className="ck-user-text flex flex-col gap-1 rounded-lg border border-border bg-surface p-3">
      <p className="font-mono text-label text-muted">
        <time dateTime={entry.occurredAt}>
          {formatDateTime(locale, new Date(entry.occurredAt))}
        </time>
      </p>
      <p>
        <span className="font-medium">{who}</span> · {wordFor(words.actions, entry.action)}
      </p>
      <p className="flex flex-wrap items-center gap-x-2">
        <span className="text-muted">{record}</span>
        <Button
          variant="quiet"
          className="px-1 underline"
          aria-label={words.history(name ?? record)}
          onClick={() => onHistory(entry.entityId, name ?? record)}
        >
          {name ?? words.history(record)}
        </Button>
      </p>
      <EntryDetails entry={entry} names={names} />
    </li>
  );
}

export function ActivityLog() {
  const { t } = useI18n();
  const words = t.activity;
  const [filter, setFilter] = useState<Filter>({});
  const [record, setRecord] = useState<string>();
  const { page, loading, problem, refresh, older } = useAuditLog(filter);

  const change = (changes: Filter) => setFilter((now) => ({ ...now, ...changes }));
  const history = (entityId: string, name: string) => {
    setRecord(name);
    setFilter({ entityId });
  };

  const why =
    problem === 'unreachable'
      ? t.access.unreachable
      : problem === 'refused'
        ? words.refused
        : undefined;
  const state: DataState<AuditEntry[]> = page
    ? { status: 'ready', data: page.entries, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? { status: 'error', title: words.loadFailed, ...(why && { description: why }) }
      : { status: 'loading' };
  const any = (label: string) => ({ value: '', label });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">{words.intro}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField
          label={words.person}
          value={filter.actorId ?? ''}
          options={[
            any(words.everyone),
            ...(page?.people ?? []).map(({ id, name }) => ({ value: id, label: name })),
          ]}
          onChange={(event) => change({ actorId: event.target.value || undefined })}
        />
        <SelectField
          label={words.recordType}
          value={filter.entityType ?? ''}
          options={[
            any(words.allRecords),
            ...Object.entries(words.records).map(([value, label]) => ({ value, label })),
          ]}
          onChange={(event) => change({ entityType: event.target.value || undefined })}
        />
        <SelectField
          label={words.kind}
          value={filter.kind ?? ''}
          options={[
            any(words.changesAndViews),
            { value: 'changes', label: words.changesOnly },
            { value: 'views', label: words.viewsOnly },
          ]}
          onChange={(event) =>
            change({ kind: (event.target.value || undefined) as Filter['kind'] })
          }
        />
        <TextField
          label={words.from}
          type="date"
          value={filter.from ?? ''}
          onChange={(event) => change({ from: event.target.value || undefined })}
        />
        <TextField
          label={words.to}
          type="date"
          value={filter.to ?? ''}
          onChange={(event) => change({ to: event.target.value || undefined })}
        />
      </div>
      {filter.entityId && record && (
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span className="ck-user-text">{words.oneRecord(record)}</span>
          <Button onClick={() => setFilter({})}>{words.showAll}</Button>
        </p>
      )}
      <TamperCheck />
      <Button className="self-start" disabled={loading} onClick={refresh}>
        {words.refresh}
      </Button>
      <DataView
        state={state}
        isEmpty={(entries) => entries.length === 0}
        empty={{ title: words.none, description: words.noneHelp }}
        onRetry={refresh}
      >
        {(entries) => (
          <>
            <ol aria-label={words.entries} className="flex flex-col gap-2">
              {entries.map((entry) => (
                <Entry
                  key={entry.seq}
                  entry={entry}
                  names={page?.names ?? {}}
                  onHistory={history}
                />
              ))}
            </ol>
            {page?.next && (
              <Button className="self-center" disabled={loading} onClick={older}>
                {words.older}
              </Button>
            )}
          </>
        )}
      </DataView>
    </div>
  );
}
