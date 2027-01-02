/** The photo with the page's four corners marked, each moved by dragging or by the arrow keys. */
import type { Colour, Corners, Point } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { draw } from './picture.ts';

const STEP = 0.01;
const arrows: Record<string, Point> = {
  ArrowLeft: { x: -STEP, y: 0 },
  ArrowRight: { x: STEP, y: 0 },
  ArrowUp: { x: 0, y: -STEP },
  ArrowDown: { x: 0, y: STEP },
};
const limit = (value: number) => Math.min(1, Math.max(0, value));
const moved = (corners: Corners, index: number, to: Point) =>
  corners.map((corner, i) =>
    i === index ? { x: limit(to.x), y: limit(to.y) } : corner,
  ) as Corners;

export function CornerPicker({
  photo,
  corners,
  onMoved,
}: {
  photo: Colour;
  corners: Corners;
  /** Once a corner has been let go, not at every step of the way. */
  onMoved: (corners: Corners) => void;
}) {
  const words = useI18n().t.clinical.paper;
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<{ index: number; corners: Corners }>();
  const shown = dragged?.corners ?? corners;

  useEffect(() => {
    if (canvas.current) draw(canvas.current, photo);
  }, [photo]);

  function drag(event: PointerEvent, index: number) {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    const to = {
      x: (event.clientX - box.left) / box.width,
      y: (event.clientY - box.top) / box.height,
    };
    setDragged({ index, corners: moved(corners, index, to) });
  }

  function release() {
    if (dragged) onMoved(dragged.corners);
    setDragged(undefined);
  }

  function nudge(event: KeyboardEvent, index: number) {
    const by = arrows[event.key];
    if (!by) return;
    event.preventDefault();
    const from = corners[index];
    if (!from) return;
    onMoved(moved(corners, index, { x: from.x + by.x, y: from.y + by.y }));
  }

  return (
    // Room for the handles of corners at the very edge of the photo.
    <div className="p-6">
      <div
        ref={frame}
        className="relative mx-auto"
        style={{ maxWidth: `calc(50dvh * ${String(photo.width / photo.height)})` }}
      >
        <canvas ref={canvas} className="block h-auto w-full" aria-label={words.photo} role="img" />
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full text-focus"
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
        >
          <polygon
            points={shown.map(({ x, y }) => `${String(x)},${String(y)}`).join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {shown.map((corner, index) => (
          <button
            key={index}
            type="button"
            aria-label={words.corners[index]}
            className="absolute flex size-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center"
            style={{ left: `${String(corner.x * 100)}%`, top: `${String(corner.y * 100)}%` }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setDragged({ index, corners });
            }}
            onPointerMove={(event) => {
              if (dragged?.index === index) drag(event, index);
            }}
            onPointerUp={release}
            onPointerCancel={() => setDragged(undefined)}
            onKeyDown={(event) => nudge(event, index)}
          >
            <span className="size-5 rounded-full border-2 border-focus bg-surface" />
          </button>
        ))}
      </div>
    </div>
  );
}
