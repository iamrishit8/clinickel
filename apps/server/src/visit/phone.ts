/**
 * Proving a patient's number before a booking is made in its name. The codes share sign-in's
 * table and limits per number, but hash differently, so that one can never be used as the other.
 */
import { createHmac, randomBytes } from 'node:crypto';
import type { Sms } from '@clinickel/adapters';
import type { RequestCodeResult, VisitVerifyResult } from '@clinickel/contracts';
import { ACCESS_LIMITS, AppError, mayRequestCode } from '@clinickel/core';
import {
  dropOldChallenges,
  insertChallenge,
  listChallenges,
  lockPhone,
  updateChallenge,
  type Database,
} from '@clinickel/db';
import { newCode, sameText, sha256 } from '../auth/secrets.ts';
import type { Logger } from '../logger.ts';
import { describeError } from '../redact.ts';

const HOUR_MS = 3_600_000;
const PROOF_LASTS_MS = 15 * 60_000;

/** Codes one clinic's page may send in an hour, to any numbers: a bound on what abuse can cost. */
export const CLINIC_CODES_PER_HOUR = 200;

const codeHash = (clinicId: string, phone: string, code: string) =>
  sha256(`visit:${clinicId}:${phone}:${code}`);

export function createPhoneProof({
  database,
  sms,
  logger,
}: {
  database: Database;
  sms: Sms;
  logger: Logger;
}) {
  // Made anew at each start: a patient part way through then asks for a code again.
  const key = randomBytes(32);
  const sign = (clinicId: string, phone: string, until: number) =>
    createHmac('sha256', key)
      .update(`${clinicId}:${phone}:${String(until)}`)
      .digest('base64url');
  const sent = new Map<string, number[]>();

  return {
    async send(clinicId: string, clinicName: string, phone: string): Promise<RequestCodeResult> {
      const now = new Date();
      const recent = (sent.get(clinicId) ?? []).filter((at) => at > now.getTime() - HOUR_MS);
      if (recent.length >= CLINIC_CODES_PER_HOUR) return { status: 'wait' };
      const code = newCode();
      const allowed = await database.withPhone(phone, async (tx) => {
        await lockPhone(tx, phone);
        await dropOldChallenges(tx, new Date(now.getTime() - HOUR_MS));
        const earlier = await listChallenges(tx);
        const times = earlier.map((challenge) => challenge.createdAt);
        if (!mayRequestCode(times, now)) return false;
        await insertChallenge(tx, {
          phone,
          codeHash: codeHash(clinicId, phone, code),
          createdAt: now,
          expiresAt: new Date(now.getTime() + ACCESS_LIMITS.codeLastsMs),
        });
        return true;
      });
      if (!allowed) return { status: 'wait' };
      sent.set(clinicId, [...recent, now.getTime()]);
      try {
        await sms.send({
          to: phone,
          text: `${code} is your code to book at ${clinicName}. It works for 5 minutes.`,
        });
      } catch (error) {
        logger.warn('booking code not sent', describeError(error));
        return { status: 'not_sent' };
      }
      return { status: 'sent' };
    },

    /** A wrong guess is returned, not thrown, so that it is counted. */
    verify(clinicId: string, phone: string, code: string): Promise<VisitVerifyResult> {
      return database.withPhone(phone, async (tx) => {
        await lockPhone(tx, phone);
        const [challenge] = await listChallenges(tx);
        const now = new Date();
        if (
          !challenge ||
          challenge.consumedAt ||
          challenge.expiresAt <= now ||
          challenge.attempts >= ACCESS_LIMITS.codeGuesses
        ) {
          return { status: 'expired' };
        }
        if (!sameText(challenge.codeHash, codeHash(clinicId, phone, code))) {
          await updateChallenge(tx, challenge.id, { attempts: challenge.attempts + 1 });
          return { status: 'wrong_code' };
        }
        await updateChallenge(tx, challenge.id, { consumedAt: now });
        const until = now.getTime() + PROOF_LASTS_MS;
        return { status: 'verified', proof: `${String(until)}.${sign(clinicId, phone, until)}` };
      });
    },

    /** Refuses unless this number was proved to this clinic's page a short while ago. */
    check(clinicId: string, phone: string, proof: string): void {
      const [until = '', signature = ''] = proof.split('.');
      const good =
        Number(until) > Date.now() && sameText(signature, sign(clinicId, phone, Number(until)));
      if (!good) {
        throw new AppError('unauthenticated', 'Please prove your phone number again.');
      }
    },
  };
}

export type PhoneProof = ReturnType<typeof createPhoneProof>;
