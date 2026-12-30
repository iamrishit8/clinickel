/**
 * Indian scripts DM Sans does not cover. All fonts ship with the app, so they work offline;
 * a browser fetches a script's file only when a page shows that script.
 */
export interface ScriptFont {
  family: string;
  packageName: string;
  /** BCP 47 codes that get this script's line height and no letter spacing. */
  languages: string[];
}

const noto = (name: string, slug: string, languages: string[]): ScriptFont => ({
  family: `${name} Variable`,
  packageName: `@fontsource-variable/${slug}`,
  languages,
});

export const scriptFonts: ScriptFont[] = [
  noto('Noto Sans Devanagari', 'noto-sans-devanagari', [
    'hi',
    'mr',
    'ne',
    'sa',
    'kok',
    'mai',
    'doi',
    'brx',
  ]),
  noto('Noto Sans Bengali', 'noto-sans-bengali', ['bn', 'as']),
  noto('Noto Sans Gurmukhi', 'noto-sans-gurmukhi', ['pa']),
  noto('Noto Sans Gujarati', 'noto-sans-gujarati', ['gu']),
  noto('Noto Sans Oriya', 'noto-sans-oriya', ['or']),
  noto('Noto Sans Tamil', 'noto-sans-tamil', ['ta']),
  noto('Noto Sans Telugu', 'noto-sans-telugu', ['te']),
  noto('Noto Sans Kannada', 'noto-sans-kannada', ['kn']),
  noto('Noto Sans Malayalam', 'noto-sans-malayalam', ['ml']),
  noto('Noto Sans Arabic', 'noto-sans-arabic', ['ks', 'sd']),
  noto('Noto Sans Ol Chiki', 'noto-sans-ol-chiki', ['sat']),
  noto('Noto Sans Meetei Mayek', 'noto-sans-meetei-mayek', ['mni']),
];

/** Urdu is read in Nastaliq, which needs far more height than the other scripts. */
export const urduFont = noto('Noto Nastaliq Urdu', 'noto-nastaliq-urdu', ['ur']);
