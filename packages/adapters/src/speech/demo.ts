/** The simulator: every recording is "heard" as the same invented words, Hindi and English mixed. */
import type { Transcriber } from './transcriber.ts';

export const DEMO_DICTATION =
  'Complaints: तीन दिन से बुखार और सूखी खांसी। Examination: throat थोड़ा लाल है, chest clear. ' +
  'Diagnosis: viral fever. Plan: गर्म पानी पिएं, तीन दिन बाद review. ' +
  'Febrinil 650 tablet, 1 tablet दिन में तीन बार खाने के बाद, 3 days. ' +
  'Cetzen 10 रात को एक, 5 days.';

export const createDemoTranscriber = (): Transcriber => ({
  model: 'simulator',
  demonstration: true,
  transcribe: () => Promise.resolve(DEMO_DICTATION),
});
