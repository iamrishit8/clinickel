# Design

The look is PLAN.md section 4. `packages/ui` implements it; `apps/web` shows the tokens and components in its gallery at `#/gallery` (`pnpm dev:web`), from `src/gallery`. A new component goes there.

## Using it

Import `@clinickel/ui/styles.css` once in an app; it includes Tailwind. Colour utilities are the token names below. Tailwind's own palette is removed, so no other colour exists.

## Colours

Values are in `packages/ui/src/tokens.ts`. After a change run `pnpm --filter @clinickel/ui tokens`. Tests hold text pairs to 4.5:1 and focus and control outlines to 3:1 in both themes; add a new pair to `tokens.test.ts`.

| Token                                    | Use                                                      |
| ---------------------------------------- | -------------------------------------------------------- |
| `page`, `surface`, `raised`              | Backgrounds                                              |
| `border`                                 | Decorative lines only                                    |
| `border-strong`                          | Outline of inputs and other controls                     |
| `ink`, `muted`                           | Text                                                     |
| `accent`, `accent-hover`, `on-accent`    | Primary action and active token. A fill only, never text |
| `focus`                                  | Focus ring: ink in light, lime in dark                   |
| `ai`, `ai-soft`, `on-ai`                 | "AI wrote this, not yet confirmed", nothing else         |
| `danger`, `warning`, `info` and `-soft`  | Clinical states, always with an icon and a word          |
| `panel-warm`, `panel-sage`, `panel-mist` | Grouping sections                                        |
| `inverse`, `on-inverse`                  | Large dark panels                                        |
| `scrim`                                  | Dims the screen behind a dialog                          |
| `series-1`, `series-2`, `series-3`       | Chart series, in that order, on `surface` only           |

## Type and shape

- DM Sans for text, DM Mono for token numbers, IDs, doses and table headers.
- Sizes: `text-display`, `text-title`, `text-heading`, `text-body`, `text-label` (with `font-mono uppercase`).
- Set `lang` on any text in another language: it gets that script's line height and no letter spacing. Set `dir` on right-to-left text, and it starts at the right. For names and free text of unknown script add `ck-user-text`.
- Fonts for Indian scripts are listed in `fonts.ts` and ship with the app.
- Corners: `rounded-sm` 8px, `rounded-md` 10px, `rounded-lg` 12px, `rounded-panel` 20px.

## Density

`data-density="comfortable"` (default, reception and tablets) or `"compact"` (doctor, pharmacy). Controls use `h-control`; text uses `text-body`.

## Theme

Follows the system. A manual choice sets `data-theme` on `<html>` and is saved on the device per user (`readThemePreference`, `saveThemePreference`, `applyThemePreference`). Apply it before the first render.

## Components

React components exported by `@clinickel/ui`. Use them instead of styling bare elements. The gallery shows each one.

| Component                                  | Rules                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `Button`                                   | `primary` once per view; `secondary` (default), `quiet`, `danger`. Set `pending` while it works   |
| `TextField`, `TextArea`, `SelectField`     | Always labelled. `error` says what to fix. Select is the device's own list, for short fixed lists |
| `Checkbox`, `RadioGroup`                   | Native controls                                                                                   |
| `SearchPicker`                             | A long list found by typing. Matches list under the box. `pickFirst` only when it is no guess     |
| `Dialog`, `DialogClose`                    | A short task. A tap outside does not close it. A bottom sheet on phones                           |
| `ConfirmDialog`                            | Before something that matters. Name the action on the button; focus starts on the safe choice     |
| `Menu`                                     | Actions, not values                                                                               |
| `Tabs`                                     | Views of one thing. Hidden panels stay mounted, so typed input survives                           |
| `ToastProvider`, `useToast`                | `success` and `info` leave after 6 s; `warning` and `danger` stay until closed. F6 reaches them   |
| `Table`                                    | Records. First column names the row; `align: 'end'` for amounts. Scrolls inside itself            |
| `Timeline`                                 | Events in the order given, each with an already formatted time                                    |
| `StatTile`                                 | One figure. `value={null}` when unknown, never 0. `concern` marks a change that is bad news       |
| `BarChart`, `LineChart`                    | See "Charts"                                                                                      |
| `ToneBadge`                                | A clinical state as colour, icon and word                                                         |
| `DataView`                                 | Wrap anything loaded: it shows loading, failed, empty or the data, never two                      |
| `EmptyState`, `LoadingState`, `ErrorState` | Used by `DataView`; alone only where there is nothing to load                                     |

Wrap the app in `ToastProvider`, and set `data-density` on `<html>`: dialogs, menus and toasts are drawn outside the screen that opened them.

**Offline:** everything, icons included, is in the app bundle, so a loaded screen behaves the same with no network (`e2e/components.spec.ts`). A toast is held in memory and lost on reload: whatever must not be missed, such as something unsent, also needs a lasting indicator on the screen.

**Data offline:** a screen showing a cached copy sets `savedCopy`, saying from when. A failed read is `status: 'error'`, never an empty list. A figure that may be missing unsynced records says so in `StatTile`'s `note`.

## Charts

Hand-drawn SVG (D029). Bars start at zero and have one series; lines take at most three, each with its own colour and marker shape. A `null` reading leaves a gap and reads "Not recorded". `reference` draws a named target or limit. Every chart has a table view, and is read by pointing, tapping or arrow keys. The title names the unit; `format` writes amounts. Points are evenly spaced, so use one only for regular periods until 5.8 adds a time axis. Never put two units on one chart. A chart needs at least one label: wrap it in `DataView` for the empty case.

The components' own words are in `components/strings.ts`, English only until 1.6.

`CommandPalette` takes a list of `Command`s: type to filter, arrows, Enter.

## Words and languages

Every word a person reads comes from `packages/i18n`: `useI18n()` gives `t` (the words), `locale` and `setLocale`.

- Add the sentence to `en.ts`, then `hi.ts`; the type check fails until every language has it.
- A sentence with a value in it is a function (`goTo: (section) => …`). Never join fragments: word order differs.
- Counted words go through `plural`, numbers and times through `formatNumber` and `formatTime`.
- Hindi is often longer. Give a phone tab a `short` label where needed.
- Names and free text are shown as typed, with `ck-user-text`; they are never translated.
- The gallery's own sample content stays in English; only the components' words follow the language.
- To add a language: its code and name in `locales.ts`, a catalogue, an entry in `messages.ts`, and Hindi's tests repeated for it.

## App shell

`apps/web/src/shell`. A screen is a section: add it to `SECTIONS` and the roles in `packages/core/src/sections.ts`, its words in every catalogue of `packages/i18n`, its icon in `sections.tsx`, and render it in `AppShell`'s `Screen`. The shell draws the page heading, so a screen does not add its own `h1`.

- Sidebar from the `md` width up; below it a bottom tab bar with four sections and "More".
- Ctrl/Cmd+K opens the palette, except over another dialog. A screen adds its actions to the palette's list.
- The account button, top right, holds the PIN, the owner's lock, the clinic's devices, switching person and signing out. While owner actions are locked a line under the header says so.
- The header always shows the connection; a fault or loss also shows a banner on every screen.
- Spacing is compact for doctor and pharmacist unless the user chooses.

**Offline:** the service worker keeps the app and its fonts, so it opens with no network and says so. It keeps no data from the API. Changing screens unmounts the one left, so a screen with typed work must keep its own draft.
