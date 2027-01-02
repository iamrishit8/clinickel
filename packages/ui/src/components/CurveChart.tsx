/**
 * Readings of one thing over a numbered axis, against named reference curves, as in a growth
 * chart. The curves are the background: grey, and named at their ends.
 */
import { formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { linePath, niceScale, spreadLabels } from './chart-scale.ts';
import { Table } from './Table.tsx';

export interface CurvePoint {
  x: number;
  y: number;
  /** When, in words. */
  label: string;
  /** Where it lies against the curves, in words. */
  note?: string | undefined;
}

export interface CurveChartProps {
  /** Says what is plotted, and the unit. */
  title: string;
  /** The x of every point of every curve, ascending. */
  xs: readonly number[];
  curves: readonly { name: string; values: readonly number[] }[];
  /** Oldest first. Those outside `xs` are left off the drawing and kept in the table. */
  points: readonly CurvePoint[];
  /** Writes a tick of the x axis. */
  xFormat: (x: number) => string;
  /** What the x axis counts, written under it. */
  xTitle: string;
  /** Column headings of the table view. */
  headings: { when: string; value: string; note: string };
}

const HEIGHT = 300;
const TOP = 12;
const BOTTOM = 40;
const CHARACTER = 8;

export function CurveChart({
  title,
  xs,
  curves,
  points,
  xFormat,
  xTitle,
  headings,
}: CurveChartProps) {
  const { locale, t } = useI18n();
  const words = t.ui;
  const format = (value: number) => formatNumber(locale, value);
  const id = useId();
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number>();
  const [asTable, setAsTable] = useState(false);

  // Drawn at the real width, so text is never stretched or shrunk.
  useEffect(() => {
    const node = plot.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const from = xs[0] ?? 0;
  const to = xs.at(-1) ?? 1;
  const drawn = points.filter((point) => point.x >= from && point.x <= to);
  const scale = niceScale(
    [...curves.flatMap((curve) => curve.values), ...drawn.map((point) => point.y)],
    { count: 6 },
  );
  const left = Math.max(...scale.ticks.map((tick) => format(tick).length)) * CHARACTER + 12;
  const right = Math.max(...curves.map((curve) => curve.name.length)) * CHARACTER + 8;
  const inner = Math.max(width - left - right, 0);
  const x = (value: number) => left + (inner * (value - from)) / (to - from || 1);
  const y = (value: number) =>
    TOP + (HEIGHT - TOP - BOTTOM) * (1 - (value - scale.min) / (scale.max - scale.min));
  const xTicks = niceScale([from, to], { count: Math.max(2, Math.floor(inner / 56)) }).ticks.filter(
    (tick) => tick >= from && tick <= to,
  );
  const ends = spreadLabels(
    curves.map((curve) => y(curve.values.at(-1) ?? 0)),
    13,
  );
  const reading = active === undefined ? undefined : drawn[active];

  function point(event: PointerEvent<SVGSVGElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const nearest = drawn.reduce(
      (best, one, index) =>
        Math.abs(x(one.x) - offset) < Math.abs(x(drawn[best]?.x ?? 0) - offset) ? index : best,
      0,
    );
    setActive(drawn.length > 0 ? nearest : undefined);
  }

  function step(event: KeyboardEvent) {
    const last = drawn.length - 1;
    const next = {
      ArrowLeft: Math.max(0, (active ?? drawn.length) - 1),
      ArrowRight: Math.min(last, (active ?? -1) + 1),
      Home: 0,
      End: last,
      Escape: undefined,
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    setActive(next[event.key as keyof typeof next]);
  }

  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption id={id} className="font-medium">
          {title}
        </figcaption>
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => setAsTable(!asTable)}
          className="h-control rounded-md px-2 text-muted underline hover:text-ink"
        >
          {words.showAsTable}
        </button>
      </div>

      {asTable && (
        <Table
          caption={title}
          hideCaption
          rows={points.map((one, index) => ({ ...one, index }))}
          rowKey={(row) => String(row.index)}
          columns={[
            { key: 'when', header: headings.when, cell: (row) => row.label },
            { key: 'value', header: headings.value, align: 'end', cell: (row) => format(row.y) },
            { key: 'note', header: headings.note, cell: (row) => row.note ?? '' },
          ]}
        />
      )}

      {/* Hidden rather than removed, so that its width stays measured. */}
      <div ref={plot} className={asTable ? 'hidden' : 'relative min-w-0'}>
        <svg
          role="img"
          aria-labelledby={id}
          aria-describedby={`${id}-help`}
          tabIndex={0}
          width="100%"
          height={HEIGHT}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setActive(undefined)}
          onKeyDown={step}
          onBlur={() => setActive(undefined)}
          className="block touch-pan-y rounded-sm text-label"
        >
          {width > 0 && (
            <>
              {scale.ticks.map((tick) => (
                <g key={tick}>
                  <line
                    x1={left}
                    x2={left + inner}
                    y1={y(tick)}
                    y2={y(tick)}
                    className="stroke-border"
                  />
                  <text
                    x={left - 6}
                    y={y(tick) + 4}
                    textAnchor="end"
                    className="fill-muted font-mono"
                  >
                    {format(tick)}
                  </text>
                </g>
              ))}
              {xTicks.map((tick) => (
                <text
                  key={tick}
                  x={x(tick)}
                  y={HEIGHT - BOTTOM + 16}
                  textAnchor="middle"
                  className="fill-muted font-mono"
                >
                  {xFormat(tick)}
                </text>
              ))}
              <text x={left + inner / 2} y={HEIGHT - 4} textAnchor="middle" className="fill-muted">
                {xTitle}
              </text>
              {curves.map((curve, order) => (
                <g key={curve.name} className="text-muted">
                  <path
                    d={linePath(
                      curve.values.map((value, i) => ({ x: x(xs[i] ?? 0), y: y(value) })),
                    )}
                    fill="none"
                    stroke="currentColor"
                    // The middle curve stands out a little from the others.
                    strokeWidth={order === Math.floor(curves.length / 2) ? 1.5 : 1}
                    opacity="0.7"
                  />
                  <text x={left + inner + 6} y={(ends[order] ?? 0) + 4} className="fill-muted">
                    {curve.name}
                  </text>
                </g>
              ))}
              <g className="text-series-1">
                <path
                  d={linePath(drawn.map((one) => ({ x: x(one.x), y: y(one.y) })))}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                {drawn.map((one, index) => (
                  <circle
                    key={index}
                    cx={x(one.x)}
                    cy={y(one.y)}
                    r={index === active ? 6 : 4}
                    fill="currentColor"
                    strokeWidth="2"
                    className="stroke-surface [paint-order:stroke]"
                  />
                ))}
              </g>
            </>
          )}
        </svg>
        <p id={`${id}-help`} className="sr-only">
          {words.chartHelp}
        </p>
        {/* Always present, so that a screen reader hears each change. */}
        <div aria-live="polite">
          {reading && (
            <div
              className="pointer-events-none absolute top-0 max-w-full rounded-md border border-border-strong bg-surface px-2 py-1"
              // Kept on the far side from the point being read, so it does not cover it.
              style={x(reading.x) < left + inner / 2 ? { right: right } : { left: left }}
            >
              <p className="text-muted">{reading.label}</p>
              <p>
                <strong className="font-medium">{format(reading.y)}</strong>{' '}
                {reading.note && <span className="text-muted">{reading.note}</span>}
              </p>
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}
