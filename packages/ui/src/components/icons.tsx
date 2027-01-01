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

export const HubIcon = icon('M2.5 3h11v7h-11zM6 13.5h4M8 10v3.5');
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
export const HomeIcon = icon('M2.5 7.5L8 3l5.5 4.5M4 6.5V13h8V6.5');
export const QueueIcon = icon('M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01');
export const CalendarIcon = icon('M3 4h10v9.5H3zM3 7h10M5.5 2.5v3M10.5 2.5v3');
export const PeopleIcon = icon('M8 7.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM3 13.5a5 4 0 0110 0');
export const NotesIcon = icon('M4 2.5h8v11H4zM6 5.5h4M6 8h4M6 10.5h2');
export const MessageIcon = icon('M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z');
export const RepeatIcon = icon('M3 7a5 4.5 0 019-2M13 9a5 4.5 0 01-9 2M12 2v3H9M4 14v-3h3');
export const PillIcon = icon(
  'M6 13.5a2.5 2.5 0 01-3.5-3.5L10 2.5A2.5 2.5 0 0113.5 6zM6 6.5L9.5 10',
);
export const FlaskIcon = icon(
  'M6 2.5h4M6.5 2.5V6L3 13a.7.7 0 00.6 1h8.8a.7.7 0 00.6-1L9.5 6V2.5M5 10h6',
);
export const HistoryIcon = icon('M3 8a5 5 0 105-5 5 5 0 00-4 2M3.5 2.5V5H6M8 5.5V8l2 1.5');
export const RupeeIcon = icon('M4 3h8M4 6h8M4 3h2a3 3 0 010 6H4l5.5 4.5');
export const StaffIcon = icon(
  'M6 7a2 2 0 100-4 2 2 0 000 4zM2.5 13a3.5 3 0 017 0M11 7a1.5 1.5 0 100-3M11 10a2.5 2.5 0 012.5 3',
);
export const ReportIcon = icon('M3 13.5V8M8 13.5V3M13 13.5V6');
export const SettingsIcon = icon('M3 4.5h6M12 4.5h1M3 11.5h1M7 11.5h6M10.5 3v3M5.5 10v3');
export const PersonIcon = icon('M8 8a3 3 0 100-6 3 3 0 000 6zM2.5 14a5.5 5.5 0 0111 0');
export const MoreIcon = icon('M3.5 8h.01M8 8h.01M12.5 8h.01');
export const SearchIcon = icon('M7 11.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM10.5 10.5l3 3');
