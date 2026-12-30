import type { Section } from '@clinickel/core';
import { Button, Dialog, MoreIcon } from '@clinickel/ui';
import { useState } from 'react';
import { hrefFor } from './routes.ts';
import { sectionInfo } from './sections.tsx';

/** How many tabs fit across a phone. */
const PHONE_TABS = 5;

interface NavigationProps {
  sections: readonly Section[];
  current: Section | undefined;
}

const linkClass =
  'flex min-h-control items-center gap-3 rounded-md px-3 hover:bg-raised aria-[current=page]:bg-raised aria-[current=page]:font-medium';

function Links({ sections, current, onChosen }: NavigationProps & { onChosen?: () => void }) {
  return (
    <ul className="flex flex-col gap-1">
      {sections.map((section) => {
        const { label, Icon } = sectionInfo[section];
        return (
          <li key={section}>
            <a
              href={hrefFor(section)}
              aria-current={section === current ? 'page' : undefined}
              onClick={onChosen}
              className={linkClass}
            >
              <Icon />
              {label}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Beside the screen on tablets and computers. */
export function Sidebar(props: NavigationProps) {
  return (
    <nav aria-label="Main" className="px-2 pb-4">
      <Links {...props} />
    </nav>
  );
}

const tabClass =
  'flex h-14 w-full flex-col items-center justify-center gap-1 border-t-2 border-transparent text-xs';
const activeTab = 'border-focus! bg-raised! font-medium!';

/** Along the bottom on phones, within reach of a thumb. What does not fit is under "More". */
export function TabBar({ sections, current }: NavigationProps) {
  const [open, setOpen] = useState(false);
  const fits = sections.length <= PHONE_TABS;
  const shown = fits ? sections : sections.slice(0, PHONE_TABS - 1);
  const rest = sections.slice(shown.length);
  const inRest = current !== undefined && rest.includes(current);

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      <ul className="flex">
        {shown.map((section) => {
          const { label, short, Icon } = sectionInfo[section];
          return (
            <li key={section} className="min-w-0 flex-1">
              <a
                href={hrefFor(section)}
                aria-current={section === current ? 'page' : undefined}
                className={`${tabClass} ${section === current ? activeTab : ''}`}
              >
                <Icon />
                {short ?? label}
              </a>
            </li>
          );
        })}
        {!fits && (
          <li className="min-w-0 flex-1">
            <Dialog
              title="More"
              open={open}
              onOpenChange={setOpen}
              trigger={
                <Button
                  variant="quiet"
                  // Over the button's own shape, so that it matches the links beside it.
                  className={`${tabClass} h-14! rounded-none! border-x-0! border-b-0! px-0! gap-1! font-normal! ${inRest ? activeTab : ''}`}
                >
                  <MoreIcon />
                  More
                </Button>
              }
            >
              <Links sections={rest} current={current} onChosen={() => setOpen(false)} />
            </Dialog>
          </li>
        )}
      </ul>
    </nav>
  );
}
