/** Signing in: what devices send and what they are told. */
import { z } from 'zod';
import { mobileNumber } from './phone.ts';
import type { StaffRole } from './roles.ts';

const code = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.');
const pin = z.string().regex(/^\d{4,6}$/, 'Use 4 to 6 digits.');

export const requestCodeInput = z.strictObject({ phone: mobileNumber });

export const verifyCodeInput = z.strictObject({
  phone: mobileNumber,
  code,
  /** Needed only when the number belongs to more than one clinic. */
  clinicId: z.uuid().optional(),
});

export const pinSignInInput = z.strictObject({
  clinicId: z.uuid(),
  staffId: z.uuid(),
  pin,
});

export const setPinInput = z.strictObject({ pin });

export const secondFactorInput = z.strictObject({ code });

/** `forget` also removes the person from this device's quick sign-in list. */
export const endSessionInput = z.strictObject({ forget: z.boolean() });

/**
 * Where an owner stands. Without `done`, owner actions are refused.
 * `sign_in_again`: no authenticator yet, and a PIN is not proof enough to add one.
 */
export type SecondFactorState = 'not_needed' | 'done' | 'enter' | 'set_up' | 'sign_in_again';

/** The signed-in person, as the app needs to know them. */
export interface Identity {
  clinicId: string;
  clinicName: string;
  staffId: string;
  fullName: string;
  /** Every role held, including those not usable yet. */
  roles: StaffRole[];
  secondFactor: SecondFactorState;
  method: 'otp' | 'pin';
  /** The device they are on, so it can be told apart in the clinic's list. */
  deviceId: string;
}

/** Someone who may return to this device with a PIN. */
export interface DevicePerson {
  clinicId: string;
  clinicName: string;
  staffId: string;
  fullName: string;
}

export interface SessionState {
  identity: Identity | null;
  people: DevicePerson[];
}

/** `not_sent`: the message service could not be reached, such as with no internet. */
export type RequestCodeResult = { status: 'sent' | 'wait' | 'not_sent' };

export type VerifyCodeResult =
  | { status: 'signed_in'; identity: Identity }
  | { status: 'choose_clinic'; clinics: { clinicId: string; name: string }[] }
  | { status: 'wrong_code' | 'expired' };

export type PinSignInResult =
  | { status: 'signed_in'; identity: Identity }
  /** `unavailable`: a code by text is needed on this device first. */
  | { status: 'wrong_pin' | 'locked' | 'unavailable' };

export type SetPinResult = { status: 'saved' | 'too_simple' | 'sign_in_again' };

export interface SecondFactorSetup {
  secret: string;
  /** For an authenticator app. */
  uri: string;
}

export type SecondFactorResult =
  { status: 'done'; identity: Identity } | { status: 'wrong_code' | 'locked' };

/** A device someone of the clinic is registered on. */
export interface RegisteredDevice {
  id: string;
  name: string;
  lastSeenAt: string;
}
