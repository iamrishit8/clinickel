/** Opens the camera and shows what it sees. Nothing is recorded or sent. */
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { CheckRow } from './CheckRow.tsx';

type Problem = 'denied' | 'none' | 'busy' | 'unsupported' | 'failed';

const problems: Record<string, Problem> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'none',
  OverconstrainedError: 'none',
  NotReadableError: 'busy',
};

export function CameraCheck() {
  const words = useI18n().t.connect;
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream>();
  const [starting, setStarting] = useState(false);
  const [size, setSize] = useState<string>();
  const [problem, setProblem] = useState<Problem>();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Whatever replaces or removes the stream also switches the camera off.
  useEffect(() => {
    if (video.current) video.current.srcObject = stream ?? null;
    return () => stream?.getTracks().forEach((track) => track.stop());
  }, [stream]);

  async function start() {
    setProblem(undefined);
    setSize(undefined);
    // Absent on addresses the browser does not trust.
    if (!navigator.mediaDevices?.getUserMedia) return setProblem('unsupported');
    setStarting(true);
    try {
      const found = await navigator.mediaDevices.getUserMedia({
        // The back camera, at a size that can read handwriting.
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      // Allowed only after the person had left this screen.
      if (!mounted.current) found.getTracks().forEach((track) => track.stop());
      else setStream(found);
    } catch (error) {
      setProblem(problems[error instanceof Error ? error.name : ''] ?? 'failed');
    } finally {
      setStarting(false);
    }
  }

  return (
    <CheckRow label={words.camera} result={problem ? 'failed' : size ? 'passed' : 'unchecked'}>
      {problem && <p role="alert">{words.cameraProblems[problem]}</p>}
      {size && <p>{words.cameraSize(size)}</p>}
      <video
        ref={video}
        className={stream ? 'w-full rounded-md' : 'hidden'}
        aria-label={words.camera}
        autoPlay
        muted
        playsInline
        // Passed only once a picture has arrived, not merely because permission was given.
        onLoadedData={(event) => {
          const { videoWidth, videoHeight } = event.currentTarget;
          setSize(`${videoWidth} × ${videoHeight}`);
        }}
      />
      {stream ? (
        <Button onClick={() => setStream(undefined)}>{words.stopCamera}</Button>
      ) : (
        <Button pending={starting} onClick={() => void start()}>
          {words.testCamera}
        </Button>
      )}
    </CheckRow>
  );
}
