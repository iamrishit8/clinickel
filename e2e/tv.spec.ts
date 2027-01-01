/**
 * The waiting-room screen with the server's answers given here, and a stand-in for the device's
 * voices: what is shown, what is said, and what happens out of reach. A screen on the real hub is
 * set up in `walk-in.ts`.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { look } from './look.ts';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const staffId = '019b76da-a800-7000-8000-0000000000d1';
const doctor = 'Dr. Arjun Deshpande';

const call = (number: number) => ({
  id: `call-${String(number)}`,
  number,
  name: 'Meena K.',
  to: 'doctor',
  staffId,
  doctorName: doctor,
  at: new Date().toISOString(),
});

const board = (calls: ReturnType<typeof call>[], withDoctor: number) => ({
  clinicName: 'Sahyadri Family Clinic',
  branchName: 'Kothrud',
  date: today,
  now: new Date().toISOString(),
  languages: 'hi-en',
  doctors: [
    {
      staffId,
      name: doctor,
      withDoctor: [{ number: withDoctor, name: 'Meena K.' }],
      atVitals: [{ number: 5, name: null }],
      next: [
        { number: 3, name: 'Lakshmi V.', wait: { state: 'expected', from: 5, to: 20 } },
        { number: 4, name: 'Farida S.', wait: null },
      ],
      more: 3,
    },
  ],
  calls,
});

async function screen(page: Page, voices: string[]) {
  const server = { answer: board([call(1)], 1), status: 200, reachable: true };
  await page.addInitScript((languages) => {
    const spoken: string[] = [];
    Object.assign(window, { spoken });
    class Words {
      onend: (() => void) | null = null;
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Words });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => languages.map((lang) => ({ lang, localService: true })),
        addEventListener: () => {},
        removeEventListener: () => {},
        speak(words: Words) {
          spoken.push(words.text);
          setTimeout(() => words.onend?.(), 10);
        },
      },
    });
    localStorage.setItem(
      'clinickel.screen',
      JSON.stringify({ clinicId: 'c', screenId: 's', secret: 'x' }),
    );
  }, voices);
  await page.route('**/api/tv/board', (route) => {
    if (!server.reachable) return route.abort();
    if (server.status !== 200) {
      return route.fulfill({ status: server.status, json: { error: { code: 'not_found' } } });
    }
    return route.fulfill({ json: { ...server.answer, now: new Date().toISOString() } });
  });
  await page.goto('/#/tv');
  await expect(page.getByRole('region', { name: doctor })).toBeVisible();
  return server;
}

const spoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);

test('shows the queue and calls each new token in Hindi, then English', async ({ page }, info) => {
  const server = await screen(page, ['hi-IN', 'en-IN']);
  const card = page.getByRole('region', { name: doctor });
  await expect(card).toContainText('Lakshmi V.');
  await expect(card).toContainText('लगभग 5–20 मिनट');
  await expect(page.getByText('आवाज़ बंद है')).toBeVisible();
  await look(page, info, 'tv');

  await page.getByRole('button', { name: 'आवाज़ चालू करें' }).click();
  // What was called before the sound was turned on is not recited.
  server.answer = board([call(1), call(2)], 2);
  await expect
    .poll(() => spoken(page), { timeout: 15_000 })
    .toEqual([
      `टोकन नंबर 2, कृपया ${doctor} के पास जाएँ।`,
      `Token number 2, please go in to ${doctor}.`,
    ]);
  for (const words of await spoken(page)) expect(words).not.toContain('Meena');
});

test('says which language it cannot speak', async ({ page }) => {
  const server = await screen(page, ['en-IN']);
  await page.getByRole('button', { name: 'आवाज़ चालू करें' }).click();
  await expect(page.getByText('इस डिवाइस में हिन्दी आवाज़ नहीं है')).toBeVisible();
  server.answer = board([call(1), call(2)], 2);
  await expect
    .poll(() => spoken(page), { timeout: 15_000 })
    .toEqual([`Token number 2, please go in to ${doctor}.`]);
});

test('keeps the last queue out of reach, without waits, and stops when turned off', async ({
  page,
}, info) => {
  const server = await screen(page, ['hi-IN', 'en-IN']);
  server.reachable = false;
  await expect(page.getByRole('status')).toContainText('कनेक्शन नहीं है', { timeout: 15_000 });
  await expect(page.getByRole('region', { name: doctor })).toContainText('Lakshmi V.');
  await expect(page.getByText('लगभग 5–20 मिनट')).toBeHidden();
  await look(page, info, 'tv-out-of-reach');

  server.reachable = true;
  server.status = 404;
  // The page is still in Hindi until it has no board to say what language it is in.
  await expect(page.getByRole('region', { name: doctor })).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole('status')).toContainText(/turned off|बंद कर दी गई/);
  await expect(page.getByRole('link', { name: /Sign in|साइन इन/ })).toBeVisible();
  await look(page, info, 'tv-turned-off');
});
