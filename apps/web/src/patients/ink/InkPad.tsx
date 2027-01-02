/**
 * The sheet being written on. A stylus or a mouse writes; a finger writes too until a stylus has
 * been used, after which touches are taken for the resting palm.
 */
import {
  INK_HEIGHT,
  INK_WIDTH,
  MAX_INK_PRESSURE,
  MAX_STROKE_POINTS,
  type InkStroke,
} from '@clinickel/contracts';
import { cutStroke, newId, strokeTouches } from '@clinickel/core';
import { useRef, useState, type PointerEvent } from 'react';
import { InkSheet, Stroke } from './InkSheet.tsx';

export type InkTool = 'pen' | 'eraser';

/** Closer points than this add nothing that can be seen. */
const MIN_STEP = 2;
const ERASER_RADIUS = 14;

interface Gesture {
  pointer: number;
  touch: boolean;
  erasing: boolean;
  points: number[];
  erased: Set<string>;
}

const within = (value: number, most: number) => Math.min(most, Math.max(0, Math.round(value)));

function pointOf(event: globalThis.PointerEvent, box: DOMRect): [number, number, number] {
  // A mouse and a finger report no true pressure.
  const pressure = event.pointerType === 'pen' ? event.pressure : 0.5;
  return [
    within(((event.clientX - box.left) / box.width) * INK_WIDTH, INK_WIDTH),
    within(((event.clientY - box.top) / box.height) * INK_HEIGHT, INK_HEIGHT),
    within(pressure * MAX_INK_PRESSURE, MAX_INK_PRESSURE),
  ];
}

export function InkPad({
  label,
  strokes,
  tool,
  room,
  onDraw,
  onErase,
}: {
  label: string;
  strokes: readonly InkStroke[];
  tool: InkTool;
  /** Points that still fit. With none, it can only be rubbed out. */
  room: number;
  onDraw: (drawn: InkStroke[]) => void;
  onErase: (ids: ReadonlySet<string>) => void;
}) {
  const gesture = useRef<Gesture>(undefined);
  const penSeen = useRef(false);
  // Held here, so that only the pad is drawn again while the pen moves.
  const [live, setLive] = useState<{ points: number[]; erased: ReadonlySet<string> }>();

  function add(now: Gesture, [x, y, pressure]: [number, number, number]) {
    if (now.erasing) {
      for (const stroke of strokes) {
        if (strokeTouches(stroke, x, y, ERASER_RADIUS)) now.erased.add(stroke.id);
      }
      return;
    }
    const { points } = now;
    const [lastX, lastY] = points.slice(-3);
    if (lastX !== undefined && lastY !== undefined) {
      if (Math.hypot(x - lastX, y - lastY) < MIN_STEP) return;
    }
    // A line stops where the sheet is full.
    if (points.length < Math.min(room, 4 * MAX_STROKE_POINTS) * 3) points.push(x, y, pressure);
  }

  const show = (now: Gesture) => setLive({ points: [...now.points], erased: new Set(now.erased) });

  function down(event: PointerEvent<SVGSVGElement>) {
    const { pointerType, pointerId, button, buttons } = event;
    const pen = pointerType === 'pen';
    const touch = pointerType === 'touch';
    if (pen) penSeen.current = true;
    if (touch && penSeen.current) return;
    // The pen takes over from a touch, which was the hand coming to rest.
    if (gesture.current && !(pen && gesture.current.touch)) return;
    // The eraser end of a stylus reports a button of its own.
    const rubbing = pen && (button === 5 || (buttons & 32) !== 0);
    if (button !== 0 && !rubbing) return;
    const erasing = rubbing || tool === 'eraser';
    if (room === 0 && !erasing) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(pointerId);
    const now = { pointer: pointerId, touch, erasing, points: [], erased: new Set<string>() };
    gesture.current = now;
    add(now, pointOf(event.nativeEvent, event.currentTarget.getBoundingClientRect()));
    show(now);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const now = gesture.current;
    if (now?.pointer !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();
    // A fast pen makes more points than the screen is drawn.
    const between = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const one of between.length > 0 ? between : [event.nativeEvent]) {
      add(now, pointOf(one, box));
    }
    show(now);
  }

  function end(event: PointerEvent<SVGSVGElement>) {
    const now = gesture.current;
    if (now?.pointer !== event.pointerId) return;
    gesture.current = undefined;
    setLive(undefined);
    // A touch the browser takes back was not meant as writing.
    if (event.type === 'pointercancel' && now.touch) return;
    if (now.erasing) {
      if (now.erased.size > 0) onErase(now.erased);
    } else if (now.points.length > 0) {
      onDraw(cutStroke(now.points).map((points) => ({ id: newId(), points })));
    }
  }

  return (
    <InkSheet
      aria-label={label}
      strokes={live ? strokes.filter((stroke) => !live.erased.has(stroke.id)) : strokes}
      // Neither scrolling nor the long-press menu may take the pen.
      className="touch-none select-none [-webkit-touch-callout:none]"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onContextMenu={(event) => event.preventDefault()}
    >
      {live && live.points.length > 0 && <Stroke points={live.points} />}
    </InkSheet>
  );
}
