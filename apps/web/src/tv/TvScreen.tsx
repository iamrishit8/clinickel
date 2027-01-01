/**
 * The waiting-room screen, filling a display read from across a room. It is written in the
 * language chosen for it, not the device's. With the server out of reach the last queue stays,
 * marked with its time and without waits; one from an earlier day is taken down.
 */
import type { Board, BoardDoctor, BoardToken, ScreenLanguages } from '@clinickel/contracts';
import { momentInIndia } from '@clinickel/core';
import { formatTime, messages, type Locale } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useEffect, useMemo } from 'react';
import { isFresh } from './calls.ts';
import { useAnnouncer } from './useAnnouncer.ts';
import { useBoard } from './useBoard.ts';

/** How long a token just called is marked out. */
const MARKED_MS = 30_000;

const SPOKEN: Record<ScreenLanguages, readonly Locale[]> = {
  'hi-en': ['hi', 'en'],
  hi: ['hi'],
  en: ['en'],
};

type Words = (typeof messages)[Locale]['tvBoard'];

/** Keeps the display from going to sleep, where the browser can. */
function useAwake() {
  useEffect(() => {
    const keep = () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      navigator.wakeLock.request('screen').catch(() => {
        // Refused: the display's own sleep setting applies.
      });
    };
    keep();
    document.addEventListener('visibilitychange', keep);
    return () => document.removeEventListener('visibilitychange', keep);
  }, []);
}

function Token({ token, large, marked }: { token: BoardToken; large?: boolean; marked?: boolean }) {
  return (
    <p
      className={`flex flex-wrap items-baseline gap-x-[0.5em] rounded-panel px-[0.25em] ${
        marked ? 'bg-accent text-on-accent' : ''
      }`}
    >
      <span className={`font-semibold tabular-nums ${large ? 'text-[3.5em]' : 'text-[1.75em]'}`}>
        {token.number}
      </span>
      {token.name && (
        <span className={`ck-user-text ${large ? 'text-[1.75em]' : 'text-[1.25em]'}`}>
          {token.name}
        </span>
      )}
    </p>
  );
}

function Doctor({
  doctor,
  words,
  called,
  live,
}: {
  doctor: BoardDoctor;
  words: Words;
  /** Numbers of this doctor's that have just been called. */
  called: ReadonlySet<number>;
  live: boolean;
}) {
  return (
    <section
      aria-label={doctor.name}
      className="flex min-w-0 flex-col gap-[0.5em] rounded-panel border border-border bg-surface p-[1em]"
    >
      <h2 className="ck-user-text text-[1.5em] font-semibold">{doctor.name}</h2>
      <div>
        <h3 className="text-muted">{words.withDoctor}</h3>
        {doctor.withDoctor.length === 0 && <p className="text-[1.75em]">{words.nobody}</p>}
        {doctor.withDoctor.map((token) => (
          <Token key={token.number} token={token} large marked={called.has(token.number)} />
        ))}
      </div>
      {doctor.atVitals.length > 0 && (
        <div>
          <h3 className="text-muted">{words.atVitals}</h3>
          {doctor.atVitals.map((token) => (
            <Token key={token.number} token={token} marked={called.has(token.number)} />
          ))}
        </div>
      )}
      {doctor.next.length > 0 && (
        <div>
          <h3 className="text-muted">{words.next}</h3>
          <ol>
            {doctor.next.map((token) => (
              <li
                key={token.number}
                className="flex flex-wrap items-baseline justify-between gap-2"
              >
                <Token token={token} />
                {live && token.wait?.state === 'expected' && (
                  <span className="text-muted">{words.wait(token.wait.from, token.wait.to)}</span>
                )}
              </li>
            ))}
          </ol>
          {doctor.more > 0 && <p className="text-muted">{words.more(doctor.more)}</p>}
        </div>
      )}
    </section>
  );
}

function Doctors({ board, words, live }: { board: Board; words: Words; live: boolean }) {
  if (board.doctors.length === 0) return <p className="text-[2em]">{words.empty}</p>;
  const recent = live ? board.calls.filter((call) => isFresh(call, board.now, MARKED_MS)) : [];
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20em),1fr))] gap-[1em]">
        {board.doctors.map((doctor) => (
          <Doctor
            key={doctor.staffId}
            doctor={doctor}
            words={words}
            live={live}
            called={
              new Set(
                recent.filter((call) => call.staffId === doctor.staffId).map((call) => call.number),
              )
            }
          />
        ))}
      </div>
      {live &&
        board.doctors.some((doctor) =>
          doctor.next.some((token) => token.wait?.state === 'expected'),
        ) && <p className="text-muted">{words.mayChange}</p>}
    </>
  );
}

export function TvScreen() {
  const device = useI18n().locale;
  const { board: answered, at, state } = useBoard();
  const languages = useMemo(
    () => (answered ? SPOKEN[answered.languages] : [device]),
    [answered?.languages, device],
  );
  const locale = languages[0] ?? device;
  const words = messages[locale].tvBoard;
  const live = state === 'live';
  // Yesterday's tokens would send someone to the wrong place.
  const board = live || answered?.date === momentInIndia(new Date()).date ? answered : undefined;
  const sound = useAnnouncer(live ? answered : undefined, languages);
  useAwake();

  const notice =
    state === 'live'
      ? undefined
      : state === 'unreachable'
        ? board && at
          ? words.stale(formatTime(locale, at))
          : words.unreachable
        : words[state];

  return (
    <main
      lang={locale}
      className="flex min-h-dvh flex-col gap-[1em] bg-page p-[1em] text-[clamp(1rem,1.5vw,2rem)] text-ink"
    >
      <header className="flex flex-wrap items-center justify-between gap-[0.5em]">
        <h1 className="ck-user-text text-[1.75em] font-semibold">
          {board ? `${board.clinicName} · ${board.branchName}` : words.title}
        </h1>
        <div className="flex flex-wrap gap-2">
          {board && !sound.on && (
            <Button variant="primary" onClick={sound.turnOn}>
              {words.soundOn}
            </Button>
          )}
          {document.fullscreenEnabled && (
            <Button
              variant="quiet"
              onClick={() =>
                void (document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement.requestFullscreen())
              }
            >
              {words.fullScreen}
            </Button>
          )}
        </div>
      </header>
      {notice && (
        <p role="status" className="rounded-panel border-2 border-border bg-surface p-[0.5em]">
          {notice}
        </p>
      )}
      {(state === 'notSetUp' || state === 'turnedOff') && (
        <a className="underline" href="#/queue">
          {words.signIn}
        </a>
      )}
      {board && !sound.on && <p>{words.soundOff}</p>}
      {board &&
        sound.on &&
        sound.silent.map((language) => (
          // Each in its own words, for whoever looks after the device.
          <p key={language} role="status" lang={language}>
            {messages[language].tvBoard.noVoice}
          </p>
        ))}
      {sound.failed && <p role="status">{words.speakFailed}</p>}
      {board && <Doctors board={board} words={words} live={live} />}
    </main>
  );
}
