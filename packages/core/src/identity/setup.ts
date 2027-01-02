/** Consultation fees, and how far a clinic has got with setting itself up. */

/** One lakh rupees: far above any consultation, so a slip of the finger is caught. */
export const MAX_FEE_PAISE = 10_000_000;

/** Rupees as typed, in whole paise. `undefined` if it is not an amount that can be a fee. */
export function paiseFromRupees(text: string, max = MAX_FEE_PAISE): number | undefined {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/,/g, ''));
  if (!match) return undefined;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return paise <= max ? paise : undefined;
}

export const rupeesFromPaise = (paise: number) =>
  paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);

export const SETUP_STEPS = [
  'clinic',
  'hours',
  'doctors',
  'fees',
  'schedule',
  'letterhead',
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

interface SetupState {
  branches: readonly { id: string; active: boolean }[];
  hours: readonly { branchId: string }[];
  doctors: readonly { staffId: string; active: boolean; profile: object | null }[];
  schedules: readonly { staffId: string; sessions: readonly unknown[] }[];
  letterhead: object | null;
}

/** Which steps are done, judged from what is saved, so it can never disagree with the records. */
export function setupProgress(state: SetupState): Record<SetupStep, boolean> {
  const open = state.branches.filter((branch) => branch.active);
  const doctors = state.doctors.filter((doctor) => doctor.active);
  return {
    clinic: open.length > 0,
    hours:
      open.length > 0 &&
      open.every((branch) => state.hours.some((period) => period.branchId === branch.id)),
    doctors: doctors.length > 0,
    fees: doctors.length > 0 && doctors.every((doctor) => doctor.profile !== null),
    schedule:
      doctors.length > 0 &&
      doctors.every((doctor) =>
        state.schedules.some((one) => one.staffId === doctor.staffId && one.sessions.length > 0),
      ),
    letterhead: state.letterhead !== null,
  };
}
