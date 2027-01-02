/** What can be read from the audit log. Run them through `query`. */
import { auditFilterInput, type AuditCheck, type AuditPage } from '@clinickel/contracts';
import {
  AUDIT_PERMISSIONS as may,
  canSeeAuditDetails,
  isPatientRecord,
  VIEW_VERBS,
} from '@clinickel/core';
import {
  countAuditEntries,
  findBrokenAuditEntries,
  findClinic,
  listBranches,
  listDeviceRows,
  listMemberships,
  patientNames,
  searchAudit,
} from '@clinickel/db';
import { z } from 'zod';
import { defineQuery } from '../pipeline/command.ts';

export const AUDIT_PAGE_SIZE = 50;

/** The IDs of other patient records that an entry about a patient refers to. */
function otherPatients(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const { mergedInto, mergedRecord } = value as Record<string, unknown>;
  return [mergedInto, mergedRecord].filter((id) => typeof id === 'string');
}

export const readAudit = defineQuery({
  permission: may.read,
  input: auditFilterInput,
  async run({ tx, actor, input }) {
    const { kind, ...search } = input;
    const verbs = kind && { list: VIEW_VERBS, matching: kind === 'views' };
    // One more than a page, to know whether there is another.
    const found = await searchAudit(tx, { ...search, verbs }, AUDIT_PAGE_SIZE + 1);
    const rows = found.slice(0, AUDIT_PAGE_SIZE);

    const staff = await listMemberships(tx);
    const people = staff.map(({ id, fullName }) => ({ id, name: fullName }));
    const clinic = await findClinic(tx);
    const names: Record<string, string> = Object.fromEntries(
      [...people, ...(await listBranches(tx)), ...(await listDeviceRows(tx))].map((named) => [
        named.id,
        named.name,
      ]),
    );
    // Consent and clinical entries are recorded against the patient, so these name one too.
    const patientRows = rows.filter((row) =>
      ['patient', 'consent', 'clinical_note', 'prescription', 'certificate'].includes(
        row.entityType,
      ),
    );
    // A merge names the other record inside what it recorded.
    const referred = patientRows
      .filter((row) => canSeeAuditDetails(actor, row.entityType))
      .flatMap((row) => [...otherPatients(row.before), ...otherPatients(row.after)]);
    const patients = await patientNames(tx, [
      ...new Set([...patientRows.map((row) => row.entityId), ...referred]),
    ]);
    for (const { id, name } of patients) {
      if (!referred.includes(id)) continue;
      names[id] = name;
    }
    const subjects = new Map([
      ...Object.entries(names),
      ...(clinic ? [[clinic.id, clinic.name] as const] : []),
      ...patients.map(({ id, name }) => [id, name] as const),
    ]);

    const viewed = new Map<string, { entityType: string; entityId: string }>();
    for (const entityId of referred) viewed.set(entityId, { entityType: 'patient', entityId });
    const entries = rows.map((row) => {
      const { id, seq, actorKind, actorId, action, entityType, entityId } = row;
      const visible = canSeeAuditDetails(actor, entityType);
      const recorded = row.before !== null || row.after !== null;
      const entityName = subjects.get(entityId) ?? null;
      // Reading this log can show a patient's record, which is then a view like any other.
      if (isPatientRecord(entityType) && ((visible && recorded) || entityName !== null)) {
        viewed.set(entityId, { entityType, entityId });
      }
      return {
        id,
        seq,
        occurredAt: row.occurredAt.toISOString(),
        actorKind,
        actorName: (actorId && names[actorId]) || null,
        action,
        entityType,
        entityId,
        entityName,
        before: visible ? row.before : null,
        after: visible ? row.after : null,
        hidden: !visible && recorded,
      };
    });

    const next = found.length > AUDIT_PAGE_SIZE ? (rows.at(-1)?.id ?? null) : null;
    const result: AuditPage = { entries, next, people, names };
    return { result, viewed: [...viewed.values()] };
  },
});

/** Recomputes the chain over every entry, so it is asked for, not run with each page. */
export const checkAudit = defineQuery({
  permission: may.read,
  input: z.strictObject({}),
  async run({ tx }) {
    const result: AuditCheck = {
      checkedAt: new Date().toISOString(),
      entries: await countAuditEntries(tx),
      broken: await findBrokenAuditEntries(tx),
    };
    return { result, viewed: [] };
  },
});
