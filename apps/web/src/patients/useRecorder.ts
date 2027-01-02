/**
 * Recording from the microphone in short clips, each complete in itself, since a speech service
 * takes only so much at once.
 */
import { CLIP_SECONDS, CLIP_TYPES, type ClipType } from '@clinickel/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Enough for speech, and small to send. */
const BITS_PER_SECOND = 32_000;

export interface Recorded {
  madeAt: number;
  type: ClipType;
  audio: string;
}

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('unreadable'));
    reader.readAsDataURL(blob);
  });

export function useRecorder(keep: (clip: Recorded) => void) {
  const [recording, setRecording] = useState(false);
  const [failed, setFailed] = useState(false);
  const stopping = useRef<() => void>(undefined);
  const starting = useRef(false);
  const gone = useRef(false);
  const kept = useRef(keep);
  useEffect(() => {
    kept.current = keep;
  }, [keep]);

  const stop = useCallback(() => {
    stopping.current?.();
    stopping.current = undefined;
    setRecording(false);
  }, []);

  // Leaving the page ends the recording and keeps what was said.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stopping.current?.();
      stopping.current = undefined;
    };
  }, []);

  async function start() {
    if (starting.current || stopping.current) return;
    starting.current = true;
    setFailed(false);
    let stream: MediaStream | undefined;
    const release = () => stream?.getTracks().forEach((track) => track.stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // The page may have been left while the browser was asking.
      if (gone.current) return release();
      const mimeType = CLIP_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const source = stream;
      let recorder: MediaRecorder;
      let timer: ReturnType<typeof setTimeout>;
      const clip = () => {
        const madeAt = Date.now();
        const chunks: Blob[] = [];
        const next = new MediaRecorder(source, {
          audioBitsPerSecond: BITS_PER_SECOND,
          ...(mimeType && { mimeType }),
        });
        next.ondataavailable = (event) => chunks.push(event.data);
        next.onstop = () => {
          const type = CLIP_TYPES.find((one) => next.mimeType.startsWith(one));
          const blob = new Blob(chunks);
          if (!type || blob.size === 0) return setFailed(true);
          void base64(blob).then(
            (audio) => kept.current({ madeAt, type, audio }),
            () => setFailed(true),
          );
        };
        next.start();
        recorder = next;
        timer = setTimeout(() => {
          const full = recorder;
          clip();
          full.stop();
        }, CLIP_SECONDS * 1000);
      };
      clip();
      stopping.current = () => {
        clearTimeout(timer);
        recorder.stop();
        release();
      };
      setRecording(true);
    } catch {
      release();
      setFailed(true);
    } finally {
      starting.current = false;
    }
  }

  return { recording, failed, start: () => void start(), stop };
}
