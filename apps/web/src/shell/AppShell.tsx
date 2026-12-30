import { sectionsFor, type Section } from '@clinickel/core';
import { Button, CommandPalette, EmptyState, SearchIcon, type Command } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { useConnection } from './connection.ts';
import { ConnectionBanner, ConnectionIndicator } from './ConnectionIndicator.tsx';
import { Sidebar, TabBar } from './Navigation.tsx';
import { usePreferences } from './preferences.ts';
import { PreferencesDialog, roleNames } from './PreferencesDialog.tsx';
import { hrefFor, sectionFromHash, useHash } from './routes.ts';
import { sectionInfo } from './sections.tsx';

/** Ctrl+K, or Cmd+K on a Mac. Not over another dialog, where leaving would lose typed input. */
function usePaletteShortcut(setOpen: (next: (open: boolean) => boolean) => void) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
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
    // A frame later, after a closing dialog has handed focus back.
    const frame = requestAnimationFrame(() => heading.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [hash]);
  return heading;
}

function Screen({ section }: { section: Section }) {
  return (
    <EmptyState
      title={`${sectionInfo[section].label} is not built yet`}
      description="Nothing is recorded or checked on this screen."
    />
  );
}

export function AppShell() {
  const preferences = usePreferences();
  const { connection, checkedAt, check } = useConnection();
  const hash = useHash();
  const [paletteOpen, setPaletteOpen] = useState(false);
  usePaletteShortcut(setPaletteOpen);
  const heading = useHeadingFocus(hash);

  const sections = sectionsFor(preferences.role);
  const asked = sectionFromHash(hash);
  const current = asked && sections.includes(asked) ? asked : undefined;
  const title = current
    ? sectionInfo[current].label
    : asked
      ? 'Not available for your role'
      : 'Page not found';

  useEffect(() => {
    document.title = `${title} · Clinickel`;
  }, [title]);

  const commands: Command[] = [
    ...sections.map((section) => ({
      id: section,
      label: `Go to ${sectionInfo[section].label}`,
      keywords: sectionInfo[section].keywords,
      run: () => {
        window.location.hash = hrefFor(section);
      },
    })),
    ...(['light', 'dark', 'system'] as const).map((theme) => ({
      id: `theme-${theme}`,
      label: theme === 'system' ? 'Use the device’s theme' : `Use the ${theme} theme`,
      keywords: 'appearance colour mode',
      run: () => preferences.chooseTheme(theme),
    })),
    {
      id: 'check-connection',
      label: 'Check the connection',
      keywords: 'offline network hub',
      run: () => void check(),
    },
  ];

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
      <button
        type="button"
        onClick={() => heading.current?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-40 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </button>
      <aside className="hidden border-r border-border bg-surface md:sticky md:top-0 md:block md:h-dvh md:overflow-y-auto print:hidden">
        <p className="px-5 py-4 text-heading">Clinickel</p>
        <Sidebar sections={sections} current={current} />
      </aside>

      <div className="min-w-0">
        <div className="sticky top-0 z-30 bg-surface pt-[env(safe-area-inset-top)] print:hidden">
          <header className="flex items-center gap-1 border-b border-border px-2 py-2 sm:gap-2 sm:px-4">
            <p className="mr-auto min-w-0 truncate px-2 text-muted">
              <span className="text-heading text-ink md:hidden">Clinickel</span>
              <span className="hidden md:inline">Viewing as {roleNames[preferences.role]}</span>
            </p>
            <Button
              variant="quiet"
              className="px-2"
              // The name keeps the visible shortcut, so saying what is on screen finds it.
              aria-label="Search actions, Ctrl K"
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
          </header>
          <ConnectionBanner connection={connection} />
        </div>

        <main className="mx-auto flex max-w-4xl flex-col gap-4 p-4 pb-24 sm:px-8 sm:pt-8 md:pb-8">
          <h1 ref={heading} tabIndex={-1} className="text-title">
            {title}
          </h1>
          {current ? (
            <Screen section={current} />
          ) : (
            <a href={hrefFor('today')} className="underline">
              Go to Today
            </a>
          )}
        </main>
      </div>

      <TabBar sections={sections} current={current} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
    </div>
  );
}
