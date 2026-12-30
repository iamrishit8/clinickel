import { z } from 'zod';

const SEPARATORS = /[\s().-]/g;

/**
 * An Indian mobile number however it was typed, as `+91` and ten digits.
 * Real numbers start with 6 to 9. 5 is accepted too, because demo and test data
 * use it so that they can never reach anyone.
 */
export const mobileNumber = z
  .string()
  .max(30)
  .transform((text) => text.replace(SEPARATORS, ''))
  .pipe(z.string().regex(/^(\+91|91|0)?[5-9]\d{9}$/, 'Enter a 10-digit mobile number.'))
  .transform((digits) => `+91${digits.slice(-10)}`);

/** A number to call a place on, which may be a landline with its area code. */
export const contactNumber = z
  .string()
  .max(30)
  .transform((text) => text.replace(SEPARATORS, ''))
  .pipe(z.string().regex(/^\+?\d{6,15}$/, 'Enter a phone number.'));
