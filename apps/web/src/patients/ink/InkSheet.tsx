import { INK_HEIGHT, INK_WIDTH, type InkStroke } from '@clinickel/contracts';
import { memo, type SVGProps } from 'react';

/** Harder pressing writes thicker. One width a stroke is enough to read it by. */
function widthOf(points: readonly number[]) {
  let total = 0;
  for (let index = 2; index < points.length; index += 3) total += points[index] ?? 0;
  return 1.5 + total / (points.length / 3) / 2;
}

function pathOf(points: readonly number[]) {
  // A single point is a dot, which the round ends of a line of no length draw.
  let path = `M${String(points[0])} ${String(points[1])}l0 0`;
  for (let index = 3; index < points.length; index += 3) {
    path += `L${String(points[index])} ${String(points[index + 1])}`;
  }
  return path;
}

export const Stroke = memo(function Stroke({ points }: { points: readonly number[] }) {
  return <path d={pathOf(points)} strokeWidth={widthOf(points)} />;
});

/** Faint lines to write along. */
const RULES = Array.from({ length: 19 }, (_, index) => (index + 1) * 70);

/** A sheet of handwriting, in the theme's own ink. */
export function InkSheet({
  strokes,
  children,
  className = '',
  ...props
}: { strokes: readonly InkStroke[] } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      role="img"
      viewBox={`0 0 ${String(INK_WIDTH)} ${String(INK_HEIGHT)}`}
      className={`block w-full max-w-xl rounded-lg border border-border bg-surface text-text ${className}`}
      {...props}
    >
      <g className="stroke-border" strokeWidth={1}>
        {RULES.map((y) => (
          <path key={y} d={`M0 ${String(y)}H${String(INK_WIDTH)}`} />
        ))}
      </g>
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        {strokes.map((stroke) => (
          <Stroke key={stroke.id} points={stroke.points} />
        ))}
        {children}
      </g>
    </svg>
  );
}
