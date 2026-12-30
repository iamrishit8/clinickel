/**
 * The interface in English, and the shape every other language must have. Sentences with a value
 * in them are functions, so each language orders its own words.
 */
import type { Section, StaffRole } from '@clinickel/core';

interface SectionWords {
  label: string;
  /** For the narrow phone tab bar, where the label does not fit. */
  short?: string;
  /** What people may type to find it. */
  keywords: string;
}

interface ConnectionWords {
  /** Short enough for a phone header. */
  short: string;
  title: string;
  detail: string;
}

const unsent = 'Do not rely on anything being saved until it reconnects.';

const roles: Record<StaffRole, string> = {
  owner: 'Owner',
  doctor: 'Doctor',
  receptionist: 'Receptionist',
  pharmacist: 'Pharmacist',
  lab: 'Lab',
  accountant: 'Accountant',
};

const sections: Record<Section, SectionWords> = {
  today: { label: 'Today', keywords: 'home start dashboard' },
  queue: { label: 'Queue', keywords: 'token walk-in waiting' },
  appointments: {
    label: 'Appointments',
    short: 'Bookings',
    keywords: 'booking slot calendar schedule',
  },
  patients: { label: 'Patients', keywords: 'register search phone' },
  consultations: {
    label: 'Consultations',
    short: 'Consults',
    keywords: 'visit prescription notes',
  },
  messages: { label: 'Messages', keywords: 'inbox whatsapp chat' },
  'follow-ups': { label: 'Follow-ups', keywords: 'reminders care programmes' },
  pharmacy: { label: 'Pharmacy', keywords: 'medicine stock dispense' },
  labs: { label: 'Labs', keywords: 'test report sample' },
  billing: { label: 'Billing', keywords: 'bill payment receipt cash upi' },
  staff: { label: 'Staff', keywords: 'attendance salary leave' },
  reports: { label: 'Reports', keywords: 'revenue numbers gst' },
  settings: { label: 'Settings', keywords: 'clinic setup hours fees' },
};

const connection: {
  checking: ConnectionWords;
  hub: ConnectionWords;
  cloud: ConnectionWords;
  faultyHub: ConnectionWords;
  faultyCloud: ConnectionWords;
  unreachable: ConnectionWords;
  noNetwork: ConnectionWords;
} = {
  checking: {
    short: 'Checking',
    title: 'Checking the connection',
    detail: 'Waiting for the first answer.',
  },
  hub: {
    short: 'Connected',
    title: 'Connected to the clinic hub',
    detail: 'The hub and its database are working. The internet connection is not checked.',
  },
  cloud: {
    short: 'Connected',
    title: 'Connected to the server',
    detail: 'The server and its database are working.',
  },
  faultyHub: {
    short: 'Fault',
    title: 'The clinic hub has a problem',
    detail: `It answers, but is not fully working. ${unsent}`,
  },
  faultyCloud: {
    short: 'Fault',
    title: 'The server has a problem',
    detail: `It answers, but is not fully working. ${unsent}`,
  },
  unreachable: {
    short: 'No connection',
    title: 'Cannot reach Clinickel',
    detail: `Check that the clinic computer is switched on. ${unsent}`,
  },
  noNetwork: {
    short: 'No network',
    title: 'This device has no network',
    detail: `Join the clinic Wi-Fi. ${unsent}`,
  },
};

export const en = {
  /** Words the components say themselves. */
  ui: {
    required: 'required',
    close: 'Close',
    commands: 'Search actions',
    commandHint: 'Where do you want to go?',
    noCommands: 'Nothing matches.',
    cancel: 'Cancel',
    notifications: 'Notifications',
    loading: 'Loading…',
    retry: 'Try again',
    notAvailable: 'Not available',
    noReading: 'Not recorded',
    showAsTable: 'Show as table',
    chartHelp: 'Use the left and right arrow keys to read each value.',
    tone: { success: 'Done', info: 'Note', warning: 'Warning', danger: 'Problem' },
  },
  roles,
  sections,
  shell: {
    skipToContent: 'Skip to content',
    mainNavigation: 'Main',
    more: 'More',
    viewingAs: (role: string) => `Viewing as ${role}`,
    searchWithShortcut: 'Search actions, Ctrl K',
    notBuilt: (section: string) => `${section} is not built yet`,
    nothingRecorded: 'Nothing is recorded or checked on this screen.',
    notForRole: 'Not available for your role',
    notFound: 'Page not found',
    goToToday: 'Go to Today',
    goTo: (section: string) => `Go to ${section}`,
    useDeviceTheme: 'Use the device’s theme',
    useLightTheme: 'Use the light theme',
    useDarkTheme: 'Use the dark theme',
    themeKeywords: 'appearance colour mode',
    useLanguage: (name: string) => `Change language to ${name}`,
    languageKeywords: 'language hindi english',
    checkConnection: 'Check the connection',
    connectionKeywords: 'offline network hub',
  },
  preferences: {
    title: 'Display and role',
    viewAs: 'View as',
    viewAsHint: 'There is no sign-in yet, so choose which role’s screens to see.',
    language: 'Language',
    theme: 'Theme',
    themes: { system: 'Same as device', light: 'Light', dark: 'Dark' },
    spacing: 'Spacing',
    densities: { auto: 'Suit my role', comfortable: 'Comfortable', compact: 'Compact' },
  },
  connection: {
    ...connection,
    /** Ends the title where it runs into the detail. */
    fullStop: '.',
    lastChecked: (time: string) => `Last checked at ${time}.`,
    checkNow: 'Check now',
  },
};

export type Messages = typeof en;
