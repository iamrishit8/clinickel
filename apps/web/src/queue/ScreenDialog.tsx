/** Turning a display into a branch's waiting-room screen, and turning screens off. */
import type { ScreenLanguages, WaitingScreen } from '@clinickel/contracts';
import { SCREEN_LANGUAGES } from '@clinickel/core';
import { formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Checkbox, ConfirmDialog, Dialog, SelectField } from '@clinickel/ui';
import { useCallback, useEffect, useState } from 'react';
import { post } from '../auth/api.ts';
import type { SessionControls } from '../auth/session.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { newSecret, saveCredential } from '../tv/credential.ts';

const TV = '#/tv';

function Setup({ branchId, signOut }: { branchId: string; signOut: SessionControls['signOut'] }) {
  const { locale, t } = useI18n();
  const words = t.screenSetup;
  const [screens, setScreens] = useState<WaitingScreen[]>();
  const [languages, setLanguages] = useState<ScreenLanguages>('hi-en');
  const [showNames, setShowNames] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  /** A window the browser would not open, to be opened by a link instead. */
  const [blocked, setBlocked] = useState(false);
  const send = useRepeatablePost();

  const load = useCallback(async () => {
    try {
      setScreens(await post<WaitingScreen[]>('/api/queue/screens', { branchId }));
    } catch {
      setFailed(true);
    }
  }, [branchId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function add(here: boolean) {
    // Opened at once: a window asked for after an answer is taken for an advertisement.
    const opened = here ? null : window.open('', '_blank');
    setBusy(true);
    setFailed(false);
    setBlocked(false);
    try {
      const { secret, secretHash } = await newSecret();
      const body = { branchId, languages, showNames, secretHash };
      const { result } = await send<{ result: { screenId: string; clinicId: string } }>(
        '/api/queue/add-screen',
        body,
      );
      saveCredential({ ...result, secret });
      if (here) {
        window.location.hash = TV;
        await signOut(true);
        return;
      }
      if (opened) opened.location.replace(`${window.location.origin}/${TV}`);
      else setBlocked(true);
      await load();
    } catch {
      opened?.close();
      setFailed(true);
    }
    setBusy(false);
  }

  async function turnOff(screenId: string) {
    try {
      await send('/api/queue/remove-screen', { screenId });
      await load();
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <SelectField
        label={words.languages}
        value={languages}
        onChange={(event) => setLanguages(event.target.value as ScreenLanguages)}
        options={SCREEN_LANGUAGES.map((value) => ({ value, label: words.choices[value] }))}
      />
      <Checkbox
        label={words.showNames}
        checked={showNames}
        onChange={(event) => setShowNames(event.target.checked)}
      />
      <div className="flex flex-col gap-1">
        <Button variant="primary" disabled={busy} onClick={() => void add(false)}>
          {words.newWindow}
        </Button>
        <p className="text-muted">{words.newWindowHelp}</p>
      </div>
      <div className="flex flex-col gap-1">
        <Button disabled={busy} onClick={() => void add(true)}>
          {words.useHere}
        </Button>
        <p className="text-muted">{words.useHereHelp}</p>
      </div>
      {blocked && (
        <a className="underline" href={TV} target="_blank">
          {words.openLink}
        </a>
      )}
      {failed && <p role="alert">{words.failed}</p>}
      <section className="flex flex-col gap-2">
        <h3 className="font-medium">{words.on}</h3>
        {screens?.length === 0 && <p className="text-muted">{words.none}</p>}
        <ul className="flex flex-col gap-2">
          {screens?.map((screen) => {
            const when = formatDateTime(locale, new Date(screen.createdAt));
            return (
              <li key={screen.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {words.added(when)}
                  <span className="block text-muted">{words.choices[screen.languages]}</span>
                </span>
                <ConfirmDialog
                  title={words.turnOff}
                  description={words.turnOffAsk}
                  confirmLabel={words.turnOff}
                  destructive
                  trigger={<Button aria-label={words.turnOffNamed(when)}>{words.turnOff}</Button>}
                  onConfirm={() => void turnOff(screen.id)}
                />
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export function ScreenDialog({
  branchId,
  signOut,
}: {
  branchId: string;
  signOut: SessionControls['signOut'];
}) {
  const words = useI18n().t.screenSetup;
  return (
    <Dialog
      title={words.title}
      description={words.description}
      trigger={<Button>{words.open}</Button>}
    >
      <Setup branchId={branchId} signOut={signOut} />
    </Dialog>
  );
}
