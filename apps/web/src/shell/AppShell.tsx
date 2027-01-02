import type { Identity } from '@clinickel/contracts';
import { sectionsFor, usableRoles, type Section, type StaffRole } from '@clinickel/core';
import { localeInfo, locales, messages } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, CommandPalette, EmptyState, SearchIcon, type Command } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { ActivityLog } from '../activity/ActivityLog.tsx';
import { AccountDialog } from '../auth/AccountDialog.tsx';
import type { SessionControls } from '../auth/session.ts';
import { OutboxProvider, useOutboxFor } from '../device/outbox.ts';
import { OutboxBanner } from '../device/OutboxBanner.tsx';
import { BillingScreen } from '../billing/BillingScreen.tsx';
import { DiscountNotice } from '../billing/DiscountNotice.tsx';
import { HubScreen } from '../hub/HubScreen.tsx';
import { MedicinesScreen } from '../medicines/MedicinesScreen.tsx';
import { PatientsScreen } from '../patients/PatientsScreen.tsx';
import { DayView } from '../queue/DayView.tsx';
import { QueueScreen } from '../queue/QueueScreen.tsx';
import { AppointmentsScreen } from '../schedule/AppointmentsScreen.tsx';
import { SetupScreen } from '../setup/SetupScreen.tsx';
import { StaffScreen } from '../setup/StaffScreen.tsx';
import { useConnection } from './connection.ts';
import { ConnectionBanner, ConnectionIndicator } from './ConnectionIndicator.tsx';
import { Sidebar, TabBar } from './Navigation.tsx';
import { usePreferences } from './preferences.ts';
import { PreferencesDialog } from './PreferencesDialog.tsx';
import { hrefFor, patientFromHash, sectionFromHash, useHash } from './routes.ts';

/** Ctrl+K, or Cmd+K on a Mac. Not over another dialog, where leaving would lose typed input. */
function usePaletteShortcut(setOpen: (next: (open: boolean) => boolean) => void) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Not Ctrl+Alt: that is AltGr, which types characters on Indian keyboard layouts.
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== 'k') return;
      // The browser's own use of the shortcut would take focus away from the app.
      event.preventDefault();
      setOpen((open) => !open && !document.querySelector('[role$="dialog"]'));
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOpen]);
}

/** After moving to another screen, keyboard and screen-reader users start at its heading. */
function useHeadingFocus(hash: string) {
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(hash);
  useEffect(() => {
    if (previous.current === hash) return;
    previous.current = hash;
    // A frame later, after a closing dialog has handed focus back. A field already chosen on the
    // new screen keeps it: taking it away would lose what is being typed.
    const frame = requestAnimationFrame(() => {
      if (!document.activeElement?.matches('input, textarea, select')) heading.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [hash]);
  return heading;
}

/** A screen only the owner role gives, before the authenticator code: nothing of it is loaded. */
function LockedScreen({ onUnlock }: { onUnlock: () => void }) {
  const { t } = useI18n();
  return (
    <EmptyState
      title={t.shell.sectionLocked}
      description={t.shell.sectionLockedHelp}
      action={<Button onClick={onUnlock}>{t.shell.unlockOwner}</Button>}
    />
  );
}

function Screen({
  section,
  roles,
  identity,
  controls,
  offline,
}: {
  identity: Identity;
  controls: SessionControls;
  offline: boolean;
  section: Section;
  roles: readonly StaffRole[];
}) {
  const { t } = useI18n();
  const { staffId } = identity;
  // Kept by the shell, which is made afresh for each person.
  const patientSearch = useRef('');
  const hash = useHash();
  // Other roles' start pages come with their own work.
  if (section === 'today' && roles.includes('receptionist')) return <DayView roles={roles} />;
  if (section === 'queue')
    return <QueueScreen roles={roles} staffId={staffId} signOut={controls.signOut} />;
  if (section === 'appointments') return <AppointmentsScreen roles={roles} />;
  if (section === 'activity') return <ActivityLog />;
  if (section === 'billing') return <BillingScreen roles={roles} />;
  if (section === 'hub') return <HubScreen identity={identity} controls={controls} />;
  if (section === 'settings') return <SetupScreen staffId={staffId} />;
  // Attendance and pay, which the accountant's screen is for, come later.
  if (section === 'staff' && roles.includes('owner')) return <StaffScreen staffId={staffId} />;
  if (section === 'consultations') return <MedicinesScreen roles={roles} />;
  if (section === 'patients') {
    const patientId = patientFromHash(hash);
    // A new page for each patient, so nothing open about one is left for the next.
    return (
      <PatientsScreen
        key={patientId ?? 'search'}
        patientId={patientId}
        roles={roles}
        remembered={patientSearch}
        offline={offline}
      />
    );
  }
  return (
    <EmptyState
      title={t.shell.notBuilt(t.sections[section].label)}
      description={t.shell.nothingRecorded}
    />
  );
}

export function AppShell({
  identity,
  controls,
}: {
  identity: Identity;
  controls: SessionControls;
}) {
  const { locale, t, setLocale } = useI18n();
  const words = t.shell;
  const preferences = usePreferences(identity.staffId, identity.roles);
  const [accountOpen, setAccountOpen] = useState(false);
  const locked = identity.secondFactor !== 'done' && identity.secondFactor !== 'not_needed';
  const { connection, checkedAt, check } = useConnection();
  const outbox = useOutboxFor(identity, connection.status === 'connected');
  const hash = useHash();
  const [paletteOpen, setPaletteOpen] = useState(false);
  usePaletteShortcut(setPaletteOpen);
  const heading = useHeadingFocus(hash);

  // What is shown, not what is allowed: the server authorises every request on its own.
  const sections = sectionsFor(identity.roles);
  // Until unlocked, the owner role opens nothing. Its screens stay listed, so they can be found.
  const usable = usableRoles(identity.roles, !locked);
  const open = sectionsFor(usable);
  const asked = sectionFromHash(hash);
  const current = asked && sections.includes(asked) ? asked : undefined;
  const title = current ? t.sections[current].label : asked ? words.notForRole : words.notFound;

  useEffect(() => {
    document.title = `${title} · Clinickel`;
  }, [title]);

  const themeCommands = {
    light: words.useLightTheme,
    dark: words.useDarkTheme,
    system: words.useDeviceTheme,
  };
  const commands: Command[] = [
    ...sections.map((section) => {
      const { label, keywords } = t.sections[section];
      // The English words work in every language: many staff type in English letters.
      const english = messages.en.sections[section];
      return {
        id: section,
        label: words.goTo(label),
        keywords: `${keywords} ${english.label} ${english.keywords}`,
        run: () => {
          window.location.hash = hrefFor(section);
        },
      };
    }),
    ...(['light', 'dark', 'system'] as const).map((theme) => ({
      id: `theme-${theme}`,
      label: themeCommands[theme],
      keywords: `${words.themeKeywords} ${messages.en.shell.themeKeywords}`,
      run: () => preferences.chooseTheme(theme),
    })),
    ...locales
      .filter((other) => other !== locale)
      .map((other) => ({
        id: `language-${other}`,
        label: words.useLanguage(localeInfo[other].name),
        keywords: `${words.languageKeywords} ${messages.en.shell.languageKeywords}`,
        run: () => setLocale(other),
      })),
    {
      id: 'check-connection',
      label: words.checkConnection,
      keywords: `${words.connectionKeywords} ${messages.en.shell.connectionKeywords}`,
      run: () => void check(),
    },
  ];

  return (
    <OutboxProvider value={outbox}>
      <div className="min-h-dvh md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
        <button
          type="button"
          onClick={() => heading.current?.focus()}
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-40 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
        >
          {words.skipToContent}
        </button>
        <aside className="hidden border-r border-border bg-surface md:sticky md:top-0 md:block md:h-dvh md:overflow-y-auto print:hidden">
          <p className="px-5 py-4 text-heading">Clinickel</p>
          <Sidebar sections={sections} current={current} />
        </aside>

        <div className="min-w-0">
          <div className="sticky top-0 z-30 bg-surface pt-[env(safe-area-inset-top)] print:hidden">
            <header className="flex items-center border-b border-border px-2 py-2 sm:gap-2 sm:px-4">
              <p className="mr-auto min-w-0 truncate text-muted sm:px-2">
                <span className="text-heading text-ink md:hidden">Clinickel</span>
                <span className="hidden md:inline">
                  {identity.fullName} · {identity.roles.map((role) => t.roles[role]).join(', ')}
                </span>
              </p>
              <Button
                variant="quiet"
                className="px-2"
                // The name keeps the visible shortcut, so saying what is on screen finds it.
                aria-label={words.searchWithShortcut}
                aria-keyshortcuts="Control+K Meta+K"
                onClick={() => setPaletteOpen(true)}
              >
                <SearchIcon />
                <span className="hidden font-mono text-label text-muted lg:inline">Ctrl K</span>
              </Button>
              <ConnectionIndicator
                connection={connection}
                checkedAt={checkedAt}
                onCheck={() => void check()}
              />
              <PreferencesDialog preferences={preferences} />
              <AccountDialog
                identity={identity}
                controls={controls}
                open={accountOpen}
                onOpenChange={setAccountOpen}
              />
            </header>
            <ConnectionBanner connection={connection} />
            <OutboxBanner />
            {locked && (
              <section
                aria-label={words.ownerLocked}
                className="flex items-center justify-between gap-3 border-b border-border px-4 py-1 text-muted"
              >
                {words.ownerLocked}
                <Button variant="quiet" onClick={() => setAccountOpen(true)}>
                  {words.unlockOwner}
                </Button>
              </section>
            )}
          </div>

          <main className="mx-auto flex max-w-4xl flex-col gap-4 p-4 pb-24 sm:px-8 sm:pt-8 md:pb-8">
            <h1 ref={heading} tabIndex={-1} className="text-title">
              {title}
            </h1>
            {current !== 'billing' && <DiscountNotice roles={usable} />}
            {current && open.includes(current) ? (
              <Screen
                section={current}
                roles={usable}
                identity={identity}
                controls={controls}
                offline={connection.status === 'unreachable'}
              />
            ) : current ? (
              <LockedScreen onUnlock={() => setAccountOpen(true)} />
            ) : (
              <a href={hrefFor('today')} className="underline">
                {words.goToToday}
              </a>
            )}
          </main>
        </div>

        <TabBar sections={sections} current={current} />
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
      </div>
    </OutboxProvider>
  );
}
