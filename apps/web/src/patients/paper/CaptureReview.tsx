/**
 * A photo before it is kept: where the page is, how it looks straightened, and what the device's
 * checks say. Warnings never stop the photo being kept, as it may be the only one there can be.
 */
import type { KeepPage } from '@clinickel/contracts';
import { PAGE_SIDE } from '@clinickel/contracts';
import {
  checkPage,
  pageSize,
  straighten,
  WHOLE_PICTURE,
  type Colour,
  type Corners,
} from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerPicker } from './CornerPicker.tsx';
import { draw, jpegOf } from './picture.ts';

export type Capture = Omit<KeepPage, 'patientId' | 'date'>;

export function CaptureReview({
  photo,
  found,
  saving,
  onKeep,
  onRetake,
}: {
  photo: Colour;
  /** The page's corners as the device found them, if it did. */
  found: Corners | undefined;
  saving: boolean;
  onKeep: (capture: Capture) => void;
  onRetake: () => void;
}) {
  const words = useI18n().t.clinical.paper;
  const [corners, setCorners] = useState(found ?? WHOLE_PICTURE);
  const [byHand, setByHand] = useState(false);
  const preview = useRef<HTMLCanvasElement>(null);
  const page = useMemo(
    () => straighten(photo, corners, pageSize(corners, photo, PAGE_SIDE)),
    [photo, corners],
  );
  const checks = useMemo(() => checkPage(page), [page]);

  useEffect(() => {
    if (preview.current) draw(preview.current, page);
  }, [page]);

  const edges = byHand ? 'moved' : found ? 'found' : 'not_found';
  const warnings = [
    edges === 'not_found' && words.edgesNotFound,
    checks.sharpness === 'blurred' && words.blurred,
    checks.sharpness === 'unchecked' && words.blurUnchecked,
    checks.glare === 'found' && words.glare,
    checks.glare === 'unchecked' && words.glareUnchecked,
  ].filter((one) => one !== false);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">{words.cornersHelp}</p>
      <CornerPicker
        photo={photo}
        corners={corners}
        onMoved={(next) => {
          setCorners(next);
          setByHand(true);
        }}
      />
      <h3 className="font-medium">{words.straightened}</h3>
      <canvas
        ref={preview}
        role="img"
        aria-label={words.straightened}
        className="mx-auto max-h-[50dvh] max-w-full rounded-md border border-border"
      />
      <ul aria-label={words.checks} aria-live="polite" className="flex flex-col gap-1">
        {warnings.length === 0 ? (
          <li>{words.noWarnings}</li>
        ) : (
          warnings.map((warning) => (
            <li key={warning} className="text-warning">
              {warning}
            </li>
          ))
        )}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          pending={saving}
          onClick={() => {
            const { sharpness, glare } = checks;
            onKeep({ ...jpegOf(page), edges, sharpness, glare });
          }}
        >
          {words.keep}
        </Button>
        <Button onClick={onRetake}>{words.retake}</Button>
      </div>
    </div>
  );
}
