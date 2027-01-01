import type { Section } from '@clinickel/core';
import {
  CalendarIcon,
  FlaskIcon,
  HistoryIcon,
  HomeIcon,
  HubIcon,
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

/** Each section's picture. Its words are in the catalogues of `@clinickel/i18n`. */
export const sectionIcons: Record<Section, ComponentType> = {
  today: HomeIcon,
  queue: QueueIcon,
  appointments: CalendarIcon,
  patients: PeopleIcon,
  consultations: NotesIcon,
  messages: MessageIcon,
  'follow-ups': RepeatIcon,
  pharmacy: PillIcon,
  labs: FlaskIcon,
  billing: RupeeIcon,
  staff: StaffIcon,
  reports: ReportIcon,
  activity: HistoryIcon,
  hub: HubIcon,
  settings: SettingsIcon,
};
