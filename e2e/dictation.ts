/**
 * Dictating the note: heard words are checked before they are added, and a recording made with the
 * hub out of reach waits on the device. Run from the patients test, as the doctor, after the note.
 * The microphone and the recorder are stand-ins; no sound is recorded.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

function standInMicrophone() {
  class Recorder {
    static isTypeSupported = (type: string) => type === 'audio/webm';
    mimeType = 'audio/webm';
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start() {}
    stop() {
      this.ondataavailable?.({ data: new Blob(['sound']) });
      this.onstop?.();
    }
  }
  Object.defineProperty(window, 'MediaRecorder', { value: Recorder, configurable: true });
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: () => Promise.resolve({ getTracks: () => [] }) },
    configurable: true,
  });
}

export async function dictation(page: Page, info: TestInfo) {
  await page.addInitScript(standInMicrophone);
  await page.reload();
  const note = page.getByRole('region', { name: 'Visit note for today' });
  const section = note.getByRole('region', { name: 'Dictation' });
  const record = async () => {
    await section.getByRole('button', { name: 'Dictate' }).click();
    await expect(section.getByRole('status')).toContainText('Recording');
    await section.getByRole('button', { name: 'Stop' }).click();
  };
  const plan = note.getByRole('textbox', { name: 'Plan', exact: true });
  const before = await plan.inputValue();
  const sections = ['Complaints', 'Examination', 'Diagnosis', 'Plan'].map((name) =>
    note.getByRole('textbox', { name, exact: true }),
  );
  const typed = await Promise.all(sections.map((field) => field.inputValue()));
  await expect(section).toContainText('the words shown are invented');

  // With the hub out of reach the recording waits, across a reload.
  await page.route('**/api/dictation/transcribe', (route) => route.abort());
  await record();
  await expect(section.getByRole('status')).toContainText('Kept on this device');
  await look(page, info, 'dictation-waiting');
  await page.reload();
  await expect(section.getByRole('status')).toContainText('Kept on this device');
  await page.unroute('**/api/dictation/transcribe');
  await section.getByRole('button', { name: 'Try now' }).click();

  await expect(section).toContainText('It is not in the note yet.');
  await expect(plan).toHaveValue(before);
  await expect(section.getByRole('textbox', { name: 'Part 4' })).toHaveValue(/review/);
  await look(page, info, 'dictation-heard');
  await section.getByRole('button', { name: 'Add to note' }).click();
  await expect(plan).toHaveValue(/गर्म पानी पिएं/);
  await expect(section.getByRole('textbox', { name: 'Part 1' })).toBeHidden();
  await expect(note.getByRole('status')).toHaveText('Saved');
  await page.reload();
  await expect(plan).toHaveValue(/गर्म पानी पिएं/);
  // The journey goes on with the note as it was typed.
  for (const [index, field] of sections.entries()) await field.fill(typed[index] ?? '');
  await expect(note.getByRole('status')).toHaveText('Saved');
}
