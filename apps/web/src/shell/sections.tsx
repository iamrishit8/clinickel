import type { Section } from '@clinickel/core';
import {
  CalendarIcon,
  FlaskIcon,
  HomeIcon,
  MessageIcon,
  NotesIcon,
  PeopleIcon,
  PillIcon,
  QueueIcon,
  RepeatIcon,
  ReportIcon,
  RupeeIcon,
  SettingsIcon,
  StaffIcon,
} from '@clinickel/ui';
import type { ComponentType } from 'react';

export interface SectionInfo {
  label: string;
  /** For the narrow phone tab bar, where the label does not fit. */
  short?: string;
  /** What people may type to find it. */
  keywords: string;
  Icon: ComponentType;
}

export const sectionInfo: Record<Section, SectionInfo> = {
  today: { label: 'Today', keywords: 'home start dashboard', Icon: HomeIcon },
  queue: { label: 'Queue', keywords: 'token walk-in waiting', Icon: QueueIcon },
  appointments: {
    label: 'Appointments',
    short: 'Bookings',
    keywords: 'booking slot calendar schedule',
    Icon: CalendarIcon,
  },
  patients: { label: 'Patients', keywords: 'register search phone', Icon: PeopleIcon },
  consultations: {
    label: 'Consultations',
    short: 'Consults',
    keywords: 'visit prescription notes',
    Icon: NotesIcon,
  },
  messages: { label: 'Messages', keywords: 'inbox whatsapp chat', Icon: MessageIcon },
  'follow-ups': { label: 'Follow-ups', keywords: 'reminders care programmes', Icon: RepeatIcon },
  pharmacy: { label: 'Pharmacy', keywords: 'medicine stock dispense', Icon: PillIcon },
  labs: { label: 'Labs', keywords: 'test report sample', Icon: FlaskIcon },
  billing: { label: 'Billing', keywords: 'bill payment receipt cash upi', Icon: RupeeIcon },
  staff: { label: 'Staff', keywords: 'attendance salary leave', Icon: StaffIcon },
  reports: { label: 'Reports', keywords: 'revenue numbers gst', Icon: ReportIcon },
  settings: { label: 'Settings', keywords: 'clinic setup hours fees', Icon: SettingsIcon },
};
