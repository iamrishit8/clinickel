import { qrModules } from './qr.ts';

/** The white margin scanners need, in modules. */
const QUIET = 4;

/**
 * A QR code drawn here, so that it works with no internet. Always dark on white, in either theme,
 * as many scanners cannot read it the other way round.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  const modules = qrModules(value);
  const size = modules.length + 2 * QUIET;
  const path = modules
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : '')))
    .join('');
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="w-full max-w-64 rounded-md"
    >
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}
