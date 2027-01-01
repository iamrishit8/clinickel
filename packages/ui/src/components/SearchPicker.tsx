import { Autocomplete } from '@base-ui/react/autocomplete';
import { useId, useState, type ReactNode } from 'react';

export interface SearchPickerProps<Item> {
  label: string;
  hint?: string;
  query: string;
  onQueryChange: (query: string) => void;
  /** The matches for `query`, best first, found by whoever holds the data. None while asking. */
  items: readonly Item[];
  itemKey: (item: Item) => string;
  /** What the box reads once it is picked. */
  itemLabel: (item: Item) => string;
  renderItem: (item: Item) => ReactNode;
  onPick: (item: Item) => void;
  /** Said under the list and to screen readers: searching, none found, or why there is no answer. */
  status?: string | undefined;
  /**
   * Whether Enter takes the first match without an arrow key first. Leave it off when the first
   * match is a guess.
   */
  pickFirst?: boolean;
  maxLength?: number;
}

/**
 * A box that offers matches as it is typed in: arrows move, Enter picks, Escape closes. The words
 * typed are never replaced by a match that has not been picked.
 *
 * The matches are listed in the page below the box, not over it: a pop-up would hide the rest of
 * the screen from screen readers, and on a phone sits under the keyboard.
 */
export function SearchPicker<Item>({
  label,
  hint,
  query,
  onQueryChange,
  items,
  itemKey,
  itemLabel,
  renderItem,
  onPick,
  status,
  pickFirst = false,
  maxLength,
}: SearchPickerProps<Item>) {
  const id = useId();
  const hintId = `${id}-hint`;
  const [open, setOpen] = useState(false);
  const shown = open && query !== '';
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <Autocomplete.Root
        inline
        open={shown}
        items={items}
        mode="none"
        value={query}
        onValueChange={(value, details) => {
          setOpen(details.reason !== 'item-press');
          onQueryChange(value);
        }}
        itemToStringValue={itemLabel}
        autoHighlight={pickFirst ? 'always' : false}
      >
        <Autocomplete.Input
          id={id}
          role="combobox"
          aria-expanded={shown}
          autoComplete="off"
          spellCheck={false}
          maxLength={maxLength}
          aria-describedby={hint ? hintId : undefined}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
          }}
          className="h-control w-full rounded-md border border-border-strong bg-surface px-3 text-ink"
        />
        {hint && (
          <p id={hintId} className="text-muted">
            {hint}
          </p>
        )}
        <div
          className={
            shown
              ? 'max-h-96 overflow-y-auto rounded-lg border border-border-strong bg-surface p-1 empty:hidden'
              : 'hidden'
          }
        >
          <Autocomplete.Status className="px-3 py-2 text-muted empty:hidden">
            {status}
          </Autocomplete.Status>
          <Autocomplete.List>
            {(item: Item) => (
              <Autocomplete.Item
                key={itemKey(item)}
                value={item}
                onClick={() => {
                  setOpen(false);
                  onPick(item);
                }}
                className="flex min-h-control cursor-default flex-col justify-center rounded-sm px-3 py-1 data-highlighted:bg-raised"
              >
                {renderItem(item)}
              </Autocomplete.Item>
            )}
          </Autocomplete.List>
        </div>
      </Autocomplete.Root>
    </div>
  );
}
