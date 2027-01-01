/** What every part of the appointment book is given. */
import type { ClinicSetup } from '@clinickel/contracts';
import type { Holiday } from '@clinickel/core';
import type { Branch } from '../setup/useClinic.ts';

export interface Book {
  branches: readonly Branch[];
  doctors: ClinicSetup['doctors'];
  schedules: ClinicSetup['schedules'];
  holidays: readonly Holiday[];
  /** What is offered. The hub decides again for every request. */
  may: { book: boolean; move: boolean; cancel: boolean; mark: boolean };
  /** Moves on whenever something was changed, so that every view asks again. */
  version: number;
  changed: () => void;
}

export const doctorName = ({ doctors }: Book, staffId: string) =>
  doctors.find((one) => one.staffId === staffId)?.fullName ?? '';
