import { themes } from '@clinickel/ui';
import { expect, test } from './fixtures.ts';

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;

test('follows the system theme, and a manual choice survives a reload', async ({
  page,
  colorScheme,
}) => {
  const system = colorScheme === 'dark' ? 'dark' : 'light';
  const other = system === 'dark' ? 'light' : 'dark';
  const body = page.locator('body');
  await page.goto('/#/gallery');
  await expect(body).toHaveCSS('background-color', rgb(themes[system].page));

  await page.getByRole('radio', { name: other }).check();
  await expect(body).toHaveCSS('background-color', rgb(themes[other].page));
  await page.reload();
  await expect(body).toHaveCSS('background-color', rgb(themes[other].page));

  await page.getByRole('radio', { name: 'system' }).check();
  await expect(body).toHaveCSS('background-color', rgb(themes[system].page));
});

test('every script renders in a font that ships with the app', async ({ page }) => {
  await page.goto('/#/gallery');
  await expect(page.getByRole('heading', { name: 'Indian scripts' })).toBeVisible();

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replaceAll('"', ''));
  });

  for (const script of [
    'Devanagari',
    'Bengali',
    'Gurmukhi',
    'Gujarati',
    'Oriya',
    'Tamil',
    'Telugu',
    'Kannada',
    'Malayalam',
    'Arabic',
    'Ol Chiki',
    'Meetei Mayek',
  ]) {
    expect(loaded).toContain(`Noto Sans ${script} Variable`);
  }
  expect(loaded).toContain('Noto Nastaliq Urdu Variable');
  expect(loaded).toContain('DM Sans Variable');
  expect(loaded).toContain('DM Mono');
});

test('fits the screen without sideways scrolling', async ({ page }) => {
  await page.goto('/#/gallery');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('right-to-left text starts at the right, inside a list too', async ({ page }) => {
  await page.goto('/#/gallery');
  await expect(page.locator('li p[lang="ur"]')).toHaveCSS('text-align', 'start');
});
