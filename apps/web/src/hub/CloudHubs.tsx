/** Cloud only: the clinic computers let in to sync, and a key for a new one. */
import type { SyncHub } from '@clinickel/contracts';
import { formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, DataView, TextField, type DataState } from '@clinickel/ui';
import { useRef, useState } from 'react';
import { get } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { field, useSubmit } from '../auth/useSubmit.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { newHubKey } from './key.ts';

interface Made {
  name: string;
  key: string;
  keyHash: string;
}

export function CloudHubs({ clinicId }: { clinicId: string }) {
  const { locale, t } = useI18n();
  const words = t.hubScreen;
  const { answer, problem, refresh } = useAnswer<{ hubs: SyncHub[] }>(
    '/api/hubs/list',
    {},
    get<{ hubs: SyncHub[] }>,
  );
  const send = useRepeatablePost();
  const { pending, error, submit } = useSubmit();
  // Kept until answered, so a repeat after a lost answer registers the same key once.
  const making = useRef<Made>(undefined);
  const [made, setMade] = useState<Made>();
  const [failed, setFailed] = useState(false);

  async function revoke(hubId: string) {
    setFailed(false);
    try {
      await send('/api/hubs/revoke', { hubId });
      refresh();
    } catch {
      setFailed(true);
    }
  }

  const state: DataState<SyncHub[]> = answer
    ? { status: 'ready', data: answer.hubs, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? { status: 'error', title: words.computersFailed }
      : { status: 'loading' };
  const when = (iso: string) => formatDateTime(locale, new Date(iso));

  return (
    <section aria-labelledby="computers" className="flex flex-col gap-3">
      <h2 id="computers" className="text-heading">
        {words.computers}
      </h2>
      <p className="text-muted">{words.computersHelp}</p>
      {failed && (
        <p role="alert" className="text-danger">
          {words.failed}
        </p>
      )}
      <DataView
        state={state}
        isEmpty={(hubs) => hubs.length === 0}
        empty={{ title: words.noComputers, description: words.noComputersHelp }}
        onRetry={refresh}
      >
        {(hubs) => (
          <ul aria-label={words.computers} className="flex flex-col gap-2">
            {hubs.map((hub) => (
              <li
                key={hub.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
              >
                <span className="ck-user-text">
                  {hub.name}
                  <span className="block text-muted">
                    {hub.lastSeenAt ? words.lastSeen(when(hub.lastSeenAt)) : words.neverSeen}
                  </span>
                </span>
                <ConfirmDialog
                  title={words.revoke}
                  description={words.revokeAsk(hub.name)}
                  confirmLabel={words.revoke}
                  destructive
                  trigger={<Button>{words.revoke}</Button>}
                  onConfirm={() => void revoke(hub.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </DataView>
      {made ? (
        <div className="flex flex-col items-start gap-2">
          <h3 className="font-medium">{words.keyFor(made.name)}</h3>
          <p>{words.keyHelp}</p>
          <pre className="w-full whitespace-pre-wrap break-all rounded-lg border border-border p-3 font-mono">
            {`CLINICKEL_CLOUD_URL=${window.location.origin}\nCLINICKEL_SYNC_KEY=${made.key}`}
          </pre>
          <Button onClick={() => setMade(undefined)}>{words.keyDone}</Button>
        </div>
      ) : (
        <form
          className="flex flex-col items-start gap-2"
          noValidate
          onSubmit={submit(async (form) => {
            const name = field(form, 'name').trim();
            if (!name) return words.nameNeeded;
            if (making.current?.name !== name) {
              making.current = { name, ...(await newHubKey(clinicId)) };
            }
            const { keyHash } = making.current;
            await send('/api/hubs/add', { name, keyHash });
            setMade(making.current);
            making.current = undefined;
            refresh();
          })}
        >
          <TextField
            label={words.computerName}
            name="name"
            maxLength={80}
            autoComplete="off"
            error={error}
          />
          <Button type="submit" pending={pending}>
            {words.addComputer}
          </Button>
        </form>
      )}
    </section>
  );
}
