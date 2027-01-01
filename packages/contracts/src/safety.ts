/** The safety check of a prescription: what was found, and what could not be looked at. */
import { z } from 'zod';

export const SAFETY_SEVERITIES = ['severe', 'moderate', 'minor'] as const;
export type SafetySeverity = (typeof SAFETY_SEVERITIES)[number];

export type SafetyKind = 'allergy' | 'interaction' | 'duplicate';

export const MIN_OVERRIDE_REASON = 3;
export const MAX_OVERRIDE_REASON = 200;
export const MAX_OVERRIDES = 60;

/** Why a doctor prescribes in spite of one warning. It holds for those lines only. */
export const safetyOverride = z.strictObject({
  /** The warning's `key`. */
  key: z.string().min(1).max(500),
  lines: z.array(z.uuid()).max(2),
  reason: z.string().trim().min(MIN_OVERRIDE_REASON).max(MAX_OVERRIDE_REASON),
});
export type SafetyOverride = z.infer<typeof safetyOverride>;

export interface SafetyWarning {
  /** What the warning is about, the same each time the same thing is found. */
  key: string;
  kind: SafetyKind;
  severity: SafetySeverity;
  /** The prescription lines involved. */
  lines: string[];
  /** The medicines involved, as written. */
  medicines: string[];
  /** The allergy, salts or drug group it turns on. */
  about: string[];
  /** From the drug database, in its own words. */
  note: string | null;
}

export type NotChecked =
  | { what: 'database_missing' | 'database_stale' | 'allergies_not_recorded' }
  | { what: 'medicine' | 'current_medicine' | 'allergy'; name: string };

export interface SafetyReport {
  /** The drug database used, or null where there is none. */
  source: { name: string; demonstration: boolean; updatedOn: string } | null;
  /** Most serious first. */
  warnings: SafetyWarning[];
  /** Empty only where everything was looked at. */
  notChecked: NotChecked[];
}
