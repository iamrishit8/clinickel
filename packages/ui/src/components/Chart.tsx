import { formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { barPath, labelStride, linePath, niceScale, type Reading } from './chart-scale.ts';
import { Table } from './Table.tsx';

export interface ChartSeries {
  name: string;
  /** One per label, in the same order. */
  values: readonly Reading[];
}

interface ChartProps {
  /** Says what is plotted, and the unit. */
  title: string;
  /** Points along the bottom, evenly spaced, oldest first. */
  labels: readonly string[];
  /** Heading of the label column in the table view, such as "Day". */
  labelHeading: string;
  format?: (value: number) => string;
  /** A target or limit, drawn dashed and named. */
  reference?: { value: number; label: string };
}

export interface BarChartProps extends ChartProps {
  series: ChartSeries;
}

export interface LineChartProps extends ChartProps {
  /** At most three: more cannot be told apart. Use separate charts. */
  series:
    | readonly [ChartSeries]
    | readonly [ChartSeries, ChartSeries]
    | readonly [ChartSeries, ChartSeries, ChartSeries];
}

export const BarChart = ({ series, ...props }: BarChartProps) => (
  <Chart {...props} kind="bar" series={[series]} />
);

export const LineChart = (props: LineChartProps) => <Chart {...props} kind="line" />;

const HEIGHT = 220;
const TOP = 16;
const BOTTOM = 24;
/** Roughly one character of the axis font, which is monospaced. */
const CHARACTER = 8;
const RIGHT = 8;
const colours = ['text-series-1', 'text-series-2', 'text-series-3'];
/** A shape each, so series differ by more than colour. */
const markers = ['M-4 0a4 4 0 108 0a4 4 0 10-8 0', 'M-3.5-3.5h7v7h-7z', 'M0-5L5 0L0 5L-5 0z'];

function Chart({
  kind,
  title,
  labels,
  labelHeading,
  series,
  format: given,
  reference,
}: ChartProps & { kind: 'bar' | 'line'; series: readonly ChartSeries[] }) {
  const { locale, t } = useI18n();
  const words = t.ui;
  const format = given ?? ((value: number) => formatNumber(locale, value));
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

  const scale = niceScale(
    [...series.flatMap((line) => line.values), ...(reference ? [reference.value] : [])],
    { includeZero: kind === 'bar' },
  );
  // As wide as the longest amount, so that lakhs are not cut off.
  const left = Math.max(...scale.ticks.map((tick) => format(tick).length)) * CHARACTER + 12;
  const inner = Math.max(width - left - RIGHT, 0);
  const band = inner / Math.max(labels.length, 1);
  const x = (index: number) => left + band * (index + 0.5);
  const y = (value: number) =>
    TOP + (HEIGHT - TOP - BOTTOM) * (1 - (value - scale.min) / (scale.max - scale.min));
  const stride = labelStride(
    labels.length,
    inner,
    Math.max(0, ...labels.map((label) => label.length)) * CHARACTER + 8,
  );
  const reading =
    active !== undefined && active >= 0 && active < labels.length ? active : undefined;
  const written = (value: Reading | undefined) =>
    value === null || value === undefined ? words.noReading : format(value);

  function point(event: PointerEvent<SVGSVGElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - left;
    setActive(Math.min(labels.length - 1, Math.max(0, Math.floor(offset / band))));
  }

  function step(event: KeyboardEvent) {
    const last = labels.length - 1;
    const next = {
      ArrowLeft: Math.max(0, (active ?? labels.length) - 1),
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

      {series.length > 1 && !asTable && (
        <ul className="flex flex-wrap gap-4">
          {series.map((line, index) => (
            <li key={line.name} className="flex items-center gap-1.5">
              <svg aria-hidden="true" viewBox="-6 -6 12 12" className={`size-3 ${colours[index]}`}>
                <path d={markers[index]} fill="currentColor" />
              </svg>
              {line.name}
            </li>
          ))}
        </ul>
      )}

      {asTable && reference && (
        <p className="text-muted">
          {reference.label} {format(reference.value)}
        </p>
      )}

      {asTable && (
        <Table
          caption={title}
          hideCaption
          rows={labels.map((label, index) => ({ label, index }))}
          rowKey={(row) => String(row.index)}
          columns={[
            { key: 'label', header: labelHeading, cell: (row) => row.label },
            ...series.map((line) => ({
              key: line.name,
              header: line.name,
              align: 'end' as const,
              cell: (row: { index: number }) => written(line.values[row.index]),
            })),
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
                    x2={width - RIGHT}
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
              {labels.map(
                (label, index) =>
                  // Counted from the newest, which must always be named.
                  (labels.length - 1 - index) % stride === 0 && (
                    <text
                      key={index}
                      x={x(index)}
                      y={HEIGHT - 6}
                      textAnchor="middle"
                      className="fill-muted font-mono"
                    >
                      {label}
                    </text>
                  ),
              )}
              {reading !== undefined && (
                <rect
                  x={x(reading) - band / 2}
                  y={TOP}
                  width={band}
                  height={HEIGHT - TOP - BOTTOM}
                  className="fill-ink opacity-5"
                />
              )}
              {kind === 'bar' &&
                series[0]?.values.map((value, index) => {
                  if (value === null) return null;
                  const thick = Math.max(Math.min(24, band - 2), 1);
                  return (
                    <path
                      key={index}
                      d={barPath(x(index) - thick / 2, thick, y(0), y(value))}
                      className="fill-series-1"
                    />
                  );
                })}
              {reference && (
                <g>
                  <line
                    x1={left}
                    x2={width - RIGHT}
                    y1={y(reference.value)}
                    y2={y(reference.value)}
                    strokeWidth="1.5"
                    strokeDasharray="6 4"
                    className="stroke-muted"
                  />
                  <text
                    x={width - RIGHT}
                    y={y(reference.value) - 4}
                    textAnchor="end"
                    className="fill-muted stroke-surface [paint-order:stroke]"
                    strokeWidth="3"
                  >
                    {reference.label} {format(reference.value)}
                  </text>
                </g>
              )}
              {kind === 'line' &&
                series.map((line, order) => {
                  const points = line.values.map((value, index) =>
                    value === null ? null : { x: x(index), y: y(value) },
                  );
                  return (
                    <g key={line.name} className={colours[order]}>
                      <path
                        d={linePath(points)}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                      {points.map(
                        (at, index) =>
                          at && (
                            <path
                              key={index}
                              d={markers[order]}
                              transform={`translate(${at.x} ${at.y})`}
                              fill="currentColor"
                              strokeWidth="2"
                              className="stroke-surface [paint-order:stroke]"
                            />
                          ),
                      )}
                    </g>
                  );
                })}
            </>
          )}
        </svg>
        <p id={`${id}-help`} className="sr-only">
          {words.chartHelp}
        </p>
        {/* Always present, so that a screen reader hears each change. */}
        <div aria-live="polite">
          {reading !== undefined && (
            <div
              className="pointer-events-none absolute top-0 max-w-full rounded-md border border-border-strong bg-surface px-2 py-1"
              // Kept on the far side from the point being read, so it does not cover it.
              style={reading < labels.length / 2 ? { right: RIGHT } : { left: left }}
            >
              <p className="text-muted">{labels[reading]}</p>
              {series.map((line) => (
                <p key={line.name}>
                  <strong className="font-medium">{written(line.values[reading])}</strong>{' '}
                  <span className="text-muted">{line.name}</span>
                </p>
              ))}
              {reference && (
                <p className="text-muted">
                  {reference.label} {format(reference.value)}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}
