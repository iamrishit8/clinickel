# Design

The look is PLAN.md section 4. `packages/ui` implements it; `apps/web` shows a specimen (`pnpm dev:web`).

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

## Type and shape

- DM Sans for text, DM Mono for token numbers, IDs, doses and table headers.
- Sizes: `text-display`, `text-title`, `text-heading`, `text-body`, `text-label` (with `font-mono uppercase`).
- Set `lang` on any text in another language: it gets that script's line height and no letter spacing. For names and free text of unknown script add `ck-user-text`.
- Fonts for Indian scripts are listed in `fonts.ts` and ship with the app.
- Corners: `rounded-sm` 8px, `rounded-md` 10px, `rounded-lg` 12px, `rounded-panel` 20px.

## Density

`data-density="comfortable"` (default, reception and tablets) or `"compact"` (doctor, pharmacy). Controls use `h-control`; text uses `text-body`.

## Theme

Follows the system. A manual choice sets `data-theme` on `<html>` and is saved on the device per user (`readThemePreference`, `saveThemePreference`, `applyThemePreference`). Apply it before the first render.

## Components

React components exported by `@clinickel/ui`. Use them instead of styling bare elements. `apps/web` shows each one.

| Component                              | Rules                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `Button`                               | `primary` once per view; `secondary` (default), `quiet`, `danger`. Set `pending` while it works   |
| `TextField`, `TextArea`, `SelectField` | Always labelled. `error` says what to fix. Select is the device's own list, for short fixed lists |
| `Checkbox`, `RadioGroup`               | Native controls                                                                                   |
| `Dialog`, `DialogClose`                | A short task. A tap outside does not close it. A bottom sheet on phones                           |
| `ConfirmDialog`                        | Before something that matters. Name the action on the button; focus starts on the safe choice     |
| `Menu`                                 | Actions, not values                                                                               |
| `Tabs`                                 | Views of one thing. Hidden panels stay mounted, so typed input survives                           |
| `ToastProvider`, `useToast`            | `success` and `info` leave after 6 s; `warning` and `danger` stay until closed. F6 reaches them   |

Wrap the app in `ToastProvider`, and set `data-density` on `<html>`: dialogs, menus and toasts are drawn outside the screen that opened them.

**Offline:** everything, icons included, is in the app bundle, so a loaded screen behaves the same with no network (`e2e/components.spec.ts`). A toast is held in memory and lost on reload: whatever must not be missed, such as something unsent, also needs a lasting indicator on the screen.

The components' own words are in `components/strings.ts`, English only until 1.6.
