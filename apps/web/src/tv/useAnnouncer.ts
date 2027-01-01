/**
 * Speaks new calls with the device's own voices, one after another, a chime before each. Only a
 * token number and the doctor's name are spoken, never the patient's: some browsers' voices send
 * the words to their maker.
 */
import type { Board, BoardCall } from '@clinickel/contracts';
import { messages, type Locale } from '@clinickel/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { newCalls, voiceFor } from './calls.ts';

/** Some browsers never say that they have finished. */
const LONGEST_MS = 20_000;
const CHIME_MS = 700;

const synth = (): SpeechSynthesis | undefined =>
  'speechSynthesis' in window ? window.speechSynthesis : undefined;

function chime(audio: AudioContext | null) {
  if (!audio) return;
  for (const [index, pitch] of [880, 660].entries()) {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const from = audio.currentTime + index * 0.25;
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.3, from);
    volume.gain.exponentialRampToValueAtTime(0.001, from + 0.4);
    tone.connect(volume).connect(audio.destination);
    tone.start(from);
    tone.stop(from + 0.4);
  }
}

/** Resolves false where the words were not spoken. */
function say(text: string, voice: SpeechSynthesisVoice) {
  return new Promise<boolean>((resolve) => {
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice;
    words.lang = voice.lang;
    words.rate = 0.9;
    const timer = setTimeout(() => resolve(false), LONGEST_MS);
    const finish = (spoken: boolean) => {
      clearTimeout(timer);
      resolve(spoken);
    };
    words.onend = () => finish(true);
    words.onerror = () => finish(false);
    synth()?.speak(words);
  });
}

function textOf(call: BoardCall, language: Locale) {
  const words = messages[language].tvBoard;
  return call.to === 'doctor'
    ? words.callDoctor(call.number, call.doctorName)
    : words.callVitals(call.number);
}

export function useAnnouncer(board: Board | undefined, languages: readonly Locale[]) {
  // Browsers speak only after someone has touched the page.
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => synth()?.getVoices() ?? []);
  const heard = useRef<Set<string> | null>(null);
  const turn = useRef(Promise.resolve());
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    const found = () => setVoices(synth()?.getVoices() ?? []);
    found();
    synth()?.addEventListener('voiceschanged', found);
    return () => synth()?.removeEventListener('voiceschanged', found);
  }, []);

  useEffect(() => {
    if (!board) return;
    const next = newCalls(board, heard.current);
    heard.current = next.heard;
    if (!on) return;
    for (const call of next.fresh) {
      turn.current = turn.current.then(async () => {
        chime(audio.current);
        await new Promise((resolve) => setTimeout(resolve, CHIME_MS));
        for (const language of languages) {
          const voice = voiceFor(voices, language);
          if (voice) setFailed(!(await say(textOf(call, language), voice)));
        }
      });
    }
    // Each board is judged once; a change of voices or sound is for the calls after it.
  }, [board]);

  const turnOn = useCallback(() => {
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    } catch {
      // No chime; the words are still spoken.
    }
    chime(audio.current);
    setOn(true);
  }, []);

  return {
    on,
    turnOn,
    failed,
    /** Languages of this screen that the device cannot speak. */
    silent: languages.filter((language) => !voiceFor(voices, language)),
  };
}
