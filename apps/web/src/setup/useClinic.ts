/**
 * The clinic as the hub holds it, kept only in memory. With the hub out of reach, what is on
 * screen stays and is marked as not fresh.
 */
import type { ClinicSetup } from '@clinickel/contracts';
import type { StaffRole } from '@clinickel/core';
import { get } from '../auth/api.ts';
import { useAnswer, type Problem } from '../patients/useAnswer.ts';

export interface Branch {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
  phone: string;
  active: boolean;
}

export interface Member {
  id: string;
  fullName: string;
  phone: string;
  roles: StaffRole[];
  registrationNumber: string | null;
  branches: 'all' | string[];
  active: boolean;
}

export interface Clinic {
  name: string;
  branches: Branch[];
  staff: Member[];
  setup: ClinicSetup;
}

const nothing = {};
// The same functions every time, as `useAnswer` requires.
const getClinic = (path: string) => get<{ name: string; branches: Branch[] }>(path);
const getStaff = (path: string) => get<Member[]>(path);
const getSetup = (path: string) => get<ClinicSetup>(path);

export function useClinic() {
  const clinic = useAnswer('/api/identity/clinic', nothing, getClinic);
  const staff = useAnswer('/api/identity/staff', nothing, getStaff);
  const setup = useAnswer('/api/identity/setup', nothing, getSetup);
  const all = [clinic, staff, setup];
  const problems = all.map((one) => one.problem);
  const problem: Problem | undefined = problems.includes('refused')
    ? 'refused'
    : problems.find((one) => one !== undefined);
  const data: Clinic | undefined =
    clinic.answer && staff.answer && setup.answer
      ? { ...clinic.answer, staff: staff.answer, setup: setup.answer }
      : undefined;
  return { data, problem, refresh: () => all.forEach((one) => one.refresh()) };
}
