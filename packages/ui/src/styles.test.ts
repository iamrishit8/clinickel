import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { themeCss } from './css.ts';
import { scriptFonts, urduFont } from './fonts.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

it('the committed stylesheet matches the tokens', () => {
  expect(read('./styles/theme.generated.css')).toBe(themeCss());
});

it.each([...scriptFonts, urduFont])('$family is shipped with the app', (font) => {
  expect(read('./styles/fonts.css')).toContain(`'${font.packageName}'`);
  const stylesheet = createRequire(import.meta.url).resolve(`${font.packageName}/index.css`);
  expect(readFileSync(stylesheet, 'utf8')).toContain(`font-family: '${font.family}'`);
});

it('no screen uses lime as a text colour', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const offenders = ['apps/web/src', 'packages/ui/src'].flatMap((folder) =>
    readdirSync(root + folder, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(tsx?|css)$/.test(file) && !file.includes('.test.'))
      .filter((file) => /\btext-accent\b/.test(readFileSync(`${root}${folder}/${file}`, 'utf8')))
      .map((file) => `${folder}/${file}`),
  );
  expect(offenders).toEqual([]);
});
