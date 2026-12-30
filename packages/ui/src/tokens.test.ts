import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.ts';
import { themes, type ColorToken } from './tokens.ts';

const BACKGROUNDS: ColorToken[] = [
  'page',
  'surface',
  'raised',
  'panel-warm',
  'panel-sage',
  'panel-mist',
];
const TEXT_PAIRS: [ColorToken, ColorToken][] = [
  ...(['ink', 'muted', 'ai', 'danger', 'warning', 'info'] as const).flatMap((text) =>
    BACKGROUNDS.map((background): [ColorToken, ColorToken] => [text, background]),
  ),
  ['on-accent', 'accent'],
  ['on-accent', 'accent-hover'],
  ['on-ai', 'ai'],
  ['on-inverse', 'inverse'],
  ['ink', 'ai-soft'],
  ['ai', 'ai-soft'],
  ['ink', 'danger-soft'],
  ['danger', 'danger-soft'],
  ['ink', 'warning-soft'],
  ['warning', 'warning-soft'],
  ['ink', 'info-soft'],
  ['info', 'info-soft'],
];

describe.each(['light', 'dark'] as const)('%s theme contrast (WCAG 2.2 AA)', (name) => {
  const theme = themes[name];

  it.each(TEXT_PAIRS)('%s text on %s is at least 4.5:1', (text, background) => {
    expect(contrastRatio(theme[text], theme[background])).toBeGreaterThanOrEqual(4.5);
  });

  // Charts are drawn on a surface card, never straight on the page or a panel.
  it.each(['series-1', 'series-2', 'series-3'] as const)(
    '%s on surface is at least 3:1',
    (series) => {
      expect(contrastRatio(theme[series], theme.surface)).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(BACKGROUNDS)('focus ring and control outline on %s are at least 3:1', (background) => {
    expect(contrastRatio(theme.focus, theme[background])).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(theme['border-strong'], theme[background])).toBeGreaterThanOrEqual(3);
  });
});

it('measures black on white as 21:1', () => {
  expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21);
});
