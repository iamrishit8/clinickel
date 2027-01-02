/** Who may read the audit log, and how much of each entry. */
import { BILLING_PERMISSIONS } from './billing/permissions.ts';
import { INSURANCE_PERMISSIONS } from './insurance/permissions.ts';
import { CERTIFICATE_PERMISSIONS } from './certificates/permissions.ts';
import { CONSENT_PERMISSIONS } from './consent/permissions.ts';
import { CLINICAL_PERMISSIONS } from './encounters/permissions.ts';
import { IDENTITY_PERMISSIONS } from './identity/permissions.ts';
import { PATIENT_PERMISSIONS } from './patients/permissions.ts';
import { MEDICINE_PERMISSIONS, PRESCRIPTION_PERMISSIONS } from './prescribing/permissions.ts';
import { isAllowed, type Actor, type Permission } from './permissions.ts';
import { DELAY_PERMISSIONS, QUEUE_PERMISSIONS, SCREEN_PERMISSIONS } from './queue/permissions.ts';
import { APPOINTMENT_PERMISSIONS } from './scheduling/permissions.ts';
import { SYNC_PERMISSIONS } from './sync/permissions.ts';
import { VITALS_PERMISSIONS } from './vitals/permissions.ts';

export const AUDIT_PERMISSIONS = {
  read: { action: 'audit.read', roles: ['owner'] },
} satisfies Record<string, Permission>;

/** An action ending in one of these showed records. Every other action changed something. */
export const VIEW_VERBS = ['read', 'list', 'search'] as const;

export const isViewAction = (action: string) =>
  VIEW_VERBS.some((verb) => action.endsWith(`.${verb}`));

/**
 * What a reader must be allowed to do to see the values recorded for a kind of record. A module
 * adds its kinds here. A kind that is not listed has its values hidden from everyone.
 */
const DETAILS: Partial<Record<string, Permission>> = {
  clinic: IDENTITY_PERMISSIONS.readClinic,
  branch: IDENTITY_PERMISSIONS.readClinic,
  staff: IDENTITY_PERMISSIONS.listStaff,
  device: IDENTITY_PERMISSIONS.listDevices,
  opening_hours: IDENTITY_PERMISSIONS.readClinic,
  doctor_profile: IDENTITY_PERMISSIONS.readClinic,
  letterhead: IDENTITY_PERMISSIONS.readClinic,
  hub: SYNC_PERMISSIONS.listHubs,
  session: AUDIT_PERMISSIONS.read,
  patient: PATIENT_PERMISSIONS.read,
  appointment: APPOINTMENT_PERMISSIONS.list,
  queue_entry: QUEUE_PERMISSIONS.list,
  waiting_screen: SCREEN_PERMISSIONS.list,
  delay_notice: DELAY_PERMISSIONS.list,
  delay_message: DELAY_PERMISSIONS.list,
  consent: CONSENT_PERMISSIONS.read,
  clinical_note: CLINICAL_PERMISSIONS.readNotes,
  paper_page: CLINICAL_PERMISSIONS.readNotes,
  vitals: VITALS_PERMISSIONS.read,
  medicine: MEDICINE_PERMISSIONS.readMedicines,
  certificate: CERTIFICATE_PERMISSIONS.readCertificates,
  service: BILLING_PERMISSIONS.listServices,
  tax_registration: BILLING_PERMISSIONS.listServices,
  bill: BILLING_PERMISSIONS.readBills,
  payment: BILLING_PERMISSIONS.readBills,
  refund: BILLING_PERMISSIONS.readBills,
  upi_account: BILLING_PERMISSIONS.listServices,
  cash_drawer: BILLING_PERMISSIONS.readCash,
  expense: BILLING_PERMISSIONS.readExpenses,
  vendor: BILLING_PERMISSIONS.readExpenses,
  books_export: BILLING_PERMISSIONS.readGst,
  insurance_policy: INSURANCE_PERMISSIONS.readClaims,
  // A claim's entries may carry the diagnosis, which the books may not see.
  claim: INSURANCE_PERMISSIONS.printClaims,
  prescription: PRESCRIPTION_PERMISSIONS.readPrescriptions,
  prescription_template: PRESCRIPTION_PERMISSIONS.readPrescriptions,
};

export function canSeeAuditDetails(actor: Actor, entityType: string): boolean {
  const needed = Object.hasOwn(DETAILS, entityType) ? DETAILS[entityType] : undefined;
  return needed !== undefined && isAllowed(actor, needed);
}

/** Records about the clinic and its own people. Showing any other kind shows a patient's record. */
const NOT_ABOUT_PATIENTS = new Set([
  'clinic',
  'branch',
  'staff',
  'device',
  'session',
  'opening_hours',
  'doctor_profile',
  'letterhead',
  'hub',
  'medicine',
  'service',
  'tax_registration',
  'cash_drawer',
  'expense',
  'vendor',
  'books_export',
  'waiting_screen',
  'delay_notice',
]);

export const isPatientRecord = (entityType: string) => !NOT_ABOUT_PATIENTS.has(entityType);
