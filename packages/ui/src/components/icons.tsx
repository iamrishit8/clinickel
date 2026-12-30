/** Drawn here so that no icon is ever fetched. Decorative: the words beside them carry the meaning. */
const icon = (path: string) =>
  function Icon() {
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4 shrink-0"
      >
        <path d={path} />
      </svg>
    );
  };

export const ChevronIcon = icon('M4 6l4 4 4-4');
export const CloseIcon = icon('M4 4l8 8M12 4l-8 8');
export const CheckIcon = icon('M3 8.5l3.5 3.5L13 4.5');
export const InfoIcon = icon('M8 7.5V11M8 5v.01M14 8A6 6 0 112 8a6 6 0 0112 0z');
export const WarningIcon = icon(
  'M8 6v3M8 11.5v.01M7 2.8L1.8 12a1 1 0 00.9 1.5h10.6a1 1 0 00.9-1.5L9 2.8a1.2 1.2 0 00-2 0z',
);
export const DangerIcon = icon('M8 4.5V9M8 11.5v.01M5.5 2h5L14 5.5v5L10.5 14h-5L2 10.5v-5z');
export const ArrowUpIcon = icon('M8 13V3.5M4 7.5l4-4 4 4');
export const ArrowDownIcon = icon('M8 3v9.5M4 8.5l4 4 4-4');
