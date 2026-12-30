import { scriptFonts, urduFont } from './fonts.ts';
import { colorTokens, themes, type ThemeName } from './tokens.ts';

const quote = (families: string[]) => families.map((family) => `'${family}'`).join(', ');

const scripts = quote(scriptFonts.map((font) => font.family));
const SANS = `'DM Sans Variable', ${scripts}, system-ui, sans-serif`;
const MONO = `'DM Mono', ${scripts}, ui-monospace, monospace`;
const URDU = `'DM Sans Variable', ${quote([urduFont.family])}, ${scripts}, serif`;

function block(selector: string, lines: string[], indent = ''): string {
  return [`${selector} {`, ...lines.map((line) => `  ${line}`), '}']
    .map((line) => indent + line)
    .join('\n');
}

function colors(name: ThemeName): string[] {
  return [
    `color-scheme: ${name};`,
    ...colorTokens.map((token) => `--ck-${token}: ${themes[name][token]};`),
  ];
}

const langs = (codes: string[]) => codes.map((code) => `:lang(${code})`).join(',\n');

/** The stylesheet built from the tokens and font list. */
export function themeCss(): string {
  return [
    '/* Generated from tokens.ts and fonts.ts by `pnpm --filter @clinickel/ui tokens`. */',
    block(':root', colors('light')),
    // Follow the system until the user picks a theme.
    [
      '@media (prefers-color-scheme: dark) {',
      block(":root:not([data-theme='light'])", colors('dark'), '  '),
      '}',
    ].join('\n'),
    block(":root[data-theme='dark']", colors('dark')),
    block('@theme inline', [
      // Drop Tailwind's palette so a screen cannot use a colour that was never contrast-checked.
      '--color-*: initial;',
      ...colorTokens.map((token) => `--color-${token}: var(--ck-${token});`),
      `--font-sans: ${SANS};`,
      `--font-mono: ${MONO};`,
    ]),
    // Tight tracking breaks joined letters and headlines, and vowel signs need more height.
    block(langs(scriptFonts.flatMap((font) => font.languages)), [
      'letter-spacing: normal;',
      'line-height: 1.6;',
    ]),
    block(langs(urduFont.languages), [
      `font-family: ${URDU};`,
      'letter-spacing: normal;',
      'line-height: 2.2;',
    ]),
  ]
    .join('\n\n')
    .concat('\n');
}
