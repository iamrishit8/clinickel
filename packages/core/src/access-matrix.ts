import { AUDIT_PERMISSIONS } from './audit.ts';
import { BILLING_PERMISSIONS } from './billing/permissions.ts';
import { CERTIFICATE_PERMISSIONS } from './certificates/permissions.ts';
import { CONSENT_PERMISSIONS } from './consent/permissions.ts';
import { CLINICAL_PERMISSIONS } from './encounters/permissions.ts';
import { IDENTITY_PERMISSIONS } from './identity/permissions.ts';
import { INSURANCE_PERMISSIONS } from './insurance/permissions.ts';
import { PATIENT_PERMISSIONS } from './patients/permissions.ts';
import type { Permission } from './permissions.ts';
import { MEDICINE_PERMISSIONS, PRESCRIPTION_PERMISSIONS } from './prescribing/permissions.ts';
import { DELAY_PERMISSIONS, QUEUE_PERMISSIONS, SCREEN_PERMISSIONS } from './queue/permissions.ts';
import { APPOINTMENT_PERMISSIONS, SCHEDULE_PERMISSIONS } from './scheduling/permissions.ts';
import { SYNC_PERMISSIONS } from './sync/permissions.ts';
import { VISIT_PERMISSIONS } from './visit/permissions.ts';
import { VITALS_PERMISSIONS } from './vitals/permissions.ts';

/**
 * Every permission there is. A module adds its set here, and the matrix in docs/SECURITY.md
 * is tested against this list, so nobody gains or loses an action unnoticed.
 */
export const ALL_PERMISSIONS: readonly Permission[] = [
  IDENTITY_PERMISSIONS,
  PATIENT_PERMISSIONS,
  CONSENT_PERMISSIONS,
  CLINICAL_PERMISSIONS,
  VITALS_PERMISSIONS,
  AUDIT_PERMISSIONS,
  SYNC_PERMISSIONS,
  SCHEDULE_PERMISSIONS,
  APPOINTMENT_PERMISSIONS,
  QUEUE_PERMISSIONS,
  SCREEN_PERMISSIONS,
  DELAY_PERMISSIONS,
  VISIT_PERMISSIONS,
  PRESCRIPTION_PERMISSIONS,
  MEDICINE_PERMISSIONS,
  CERTIFICATE_PERMISSIONS,
  BILLING_PERMISSIONS,
  INSURANCE_PERMISSIONS,
].flatMap((set) => Object.values(set));
