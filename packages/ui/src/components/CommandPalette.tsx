import { useI18n } from '@clinickel/i18n/react';
import { Autocomplete } from '@base-ui/react/autocomplete';
import { Dialog } from '@base-ui/react/dialog';

export interface Command {
  id: string;
  label: string;
  /** Other words people may type for it. */
  keywords?: string;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: readonly Command[];
}

/** Every word typed must appear in the label or the keywords. */
export function matchesCommand(command: Pick<Command, 'label' | 'keywords'>, query: string) {
  const text = `${command.label} ${command.keywords ?? ''}`.toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** Type to find an action; arrows to choose, Enter to run, Escape to leave. */
export function CommandPalette({ open, onOpenChange, commands }: CommandPaletteProps) {
  const words = useI18n().t.ui;
  return (
    <Dialog.Root open={open} onOpenChange={(next: boolean) => onOpenChange(next)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim/60" />
        {/* At the top, so a phone keyboard does not cover the list. */}
        <Dialog.Popup className="fixed inset-x-2 top-2 z-50 mx-auto flex max-h-[70dvh] max-w-lg flex-col gap-2 rounded-panel border border-border bg-surface p-2 text-body text-ink shadow-lg sm:top-[12vh]">
          <Dialog.Title className="sr-only">{words.commands}</Dialog.Title>
          <Autocomplete.Root
            inline
            open
            autoHighlight="always"
            keepHighlight
            items={commands}
            itemToStringValue={(command: Command) => command.label}
            filter={(command: Command, query: string) => matchesCommand(command, query)}
          >
            <Autocomplete.Input
              aria-label={words.commands}
              placeholder={words.commandHint}
              className="h-control w-full shrink-0 rounded-md border border-border-strong bg-surface px-3"
            />
            <Autocomplete.Empty className="text-muted">
              <p className="px-3 py-2">{words.noCommands}</p>
            </Autocomplete.Empty>
            <Autocomplete.List className="overflow-y-auto overscroll-contain">
              {(command: Command) => (
                <Autocomplete.Item
                  key={command.id}
                  value={command}
                  onClick={() => {
                    onOpenChange(false);
                    command.run();
                  }}
                  className="flex min-h-control cursor-default items-center rounded-sm px-3 data-highlighted:bg-raised data-highlighted:font-medium"
                >
                  {command.label}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Root>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
