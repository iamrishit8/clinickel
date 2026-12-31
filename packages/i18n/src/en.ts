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
  activity: { label: 'Activity log', short: 'Log', keywords: 'audit history who changed saw' },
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
    account: (name: string) => `Account of ${name}`,
    ownerLocked: 'Owner actions are locked.',
    unlockOwner: 'Unlock',
    sectionLocked: 'This screen is locked',
    sectionLockedHelp: 'It is for the owner. Enter your authenticator code to open it.',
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
    title: 'Display',
    language: 'Language',
    theme: 'Theme',
    themes: { system: 'Same as device', light: 'Light', dark: 'Dark' },
    spacing: 'Spacing',
    densities: { auto: 'Suit my role', comfortable: 'Comfortable', compact: 'Compact' },
  },
  access: {
    title: 'Sign in',
    phone: 'Mobile number',
    sendCode: 'Send code',
    code: '6-digit code',
    codeSent: (phone: string) =>
      `If ${phone} belongs to someone on the staff, a code has been sent to it.`,
    confirmCode: 'Sign in',
    otherNumber: 'Use another number',
    wait: 'A code was asked for just now. Wait a little, then try again.',
    notSent:
      'The code could not be sent. The clinic may be without internet. A PIN still works on a computer you have used before.',
    wrongCode: 'That code is not right. Check the latest message.',
    expired: 'That code no longer works. Ask for a new one.',
    badPhone: 'Enter a 10-digit mobile number.',
    badCode: 'Enter the 6 digits from the message.',
    failed: 'That did not work. Try again.',
    unreachable: 'Cannot reach the clinic server. Check the Wi-Fi, then try again.',
    retry: 'Try again',
    chooseClinic: 'Which clinic?',
    quickSignIn: 'On this computer',
    pin: 'PIN',
    pinFor: (name: string) => `PIN for ${name}`,
    wrongPin: 'That PIN is not right.',
    pinLocked: 'Too many wrong tries. Sign in with a code sent to your mobile.',
    pinUnavailable: 'Sign in with a code sent to your mobile first.',
    back: 'Back',
    yourPin: 'PIN for this computer',
    pinHint:
      '4 to 6 digits. It lets you switch back quickly on computers where you have signed in with a code.',
    savePin: 'Save PIN',
    pinSaved: 'PIN saved.',
    pinTooSimple: 'Too easy to guess. Avoid repeated or running digits.',
    pinNeedsCode: 'To set or change your PIN, sign in with a code sent to your mobile.',
    badPin: 'Use 4 to 6 digits.',
    secondFactor: 'Owner lock',
    secondFactorDone: 'Owner actions are unlocked.',
    secondFactorEnter: 'Enter the code from your authenticator app to unlock owner actions.',
    secondFactorSetUp:
      'Owner actions need a second code. Add this key to an authenticator app, then enter the code it shows.',
    secondFactorSignIn:
      'To add an authenticator app, sign in with a code sent to your mobile first.',
    showKey: 'Show the key',
    key: 'Key',
    openAuthenticator: 'Open in authenticator app',
    authenticatorCode: 'Code from the app',
    unlock: 'Unlock owner actions',
    codeLocked: 'Too many wrong codes. Wait 15 minutes.',
    wrongAuthenticatorCode: 'That code is not right. Wait for the next one and try again.',
    devices: 'Devices signed in to this clinic',
    devicesFailed: 'The devices could not be loaded.',
    lastUsed: (when: string) => `Last used ${when}`,
    thisDevice: 'this computer',
    signOutDevice: 'Sign out device',
    signOutDeviceAsk: (name: string) =>
      `${name} will be signed out at once. PINs will stop working on it until each person signs in with a code again.`,
    switchPerson: 'Switch person',
    signOut: 'Sign out and remove me from this computer',
  },
  activity: {
    intro: 'Who saw or changed what. Entries cannot be edited or removed.',
    loadFailed: 'The activity log could not be loaded.',
    refused: 'Unlock owner actions, then try again.',
    savedCopy: 'Could not refresh. These entries were loaded earlier.',
    person: 'Person',
    everyone: 'Everyone',
    recordType: 'Kind of record',
    allRecords: 'All records',
    kind: 'What happened',
    changesAndViews: 'Changes and views',
    changesOnly: 'Changes only',
    viewsOnly: 'Views only',
    from: 'From date',
    to: 'To date',
    oneRecord: (name: string) => `Showing only: ${name}`,
    showAll: 'Show all records',
    refresh: 'Refresh',
    none: 'Nothing recorded',
    noneHelp: 'No entry matches these filters.',
    entries: 'Entries, newest first',
    older: 'Show older entries',
    automatic: 'Clinickel (automatic)',
    unknownPerson: 'Unknown person',
    history: (name: string) => `History of ${name}`,
    details: 'Before and after',
    field: 'Detail',
    before: 'Before',
    after: 'After',
    hidden: 'Your role may not see what was recorded here.',
    yes: 'Yes',
    no: 'No',
    all: 'All branches',
    notChecked: 'Tampering: not checked.',
    check: 'Check for tampering',
    checking: 'Checking…',
    checkFailed: 'Tampering: not checked. The check could not run.',
    intact: (count: string) =>
      `Checked ${count} entries: none altered or missing in between. This check cannot tell whether the newest entries were removed.`,
    broken: (numbers: string) =>
      `Warning: the log has been tampered with, at entry ${numbers}. Keep this computer's backups and get help.`,
    actions: {
      'clinic.create': 'Set up the clinic',
      'clinic.rename': 'Renamed the clinic',
      'clinic.read': 'Looked at the clinic',
      'branch.add': 'Added a branch',
      'branch.update': 'Changed a branch',
      'staff.add': 'Added a person',
      'staff.update': 'Changed a person',
      'staff.list': 'Looked at the staff list',
      'device.list': 'Looked at the devices',
      'device.register': 'Added a device',
      'device.revoke': 'Signed a device out',
      'session.start': 'Signed in',
      'session.end': 'Signed out',
      'pin.set': 'Set a PIN',
      'pin.lock': 'PIN locked after wrong tries',
      'second_factor.set_up': 'Started adding an authenticator',
      'second_factor.confirm': 'Added an authenticator',
      'second_factor.enter': 'Unlocked owner actions',
      'second_factor.lock': 'Owner lock closed after wrong codes',
      'second_factor.reset': 'Reset an authenticator',
      'clinical_note.read': 'Looked at clinical notes',
      'clinical_note.write': 'Wrote clinical notes',
      'audit.read': 'Saw a record in the activity log',
    },
    records: {
      clinic: 'Clinic',
      branch: 'Branch',
      staff: 'Person on the staff',
      device: 'Device',
      session: 'Sign-in',
      patient: 'Patient',
    },
    fields: {
      name: 'Name',
      fullName: 'Full name',
      phone: 'Phone',
      roles: 'Roles',
      registrationNumber: 'Registration number',
      branches: 'Branches',
      active: 'Active',
      address: 'Address',
      city: 'City',
      state: 'State',
      pinCode: 'PIN code',
      method: 'Signed in by',
      deviceId: 'Device',
      id: 'ID',
    },
    methods: { otp: 'Code by text', pin: 'PIN' },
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
