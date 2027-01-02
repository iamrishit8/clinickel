/** A patient's bills, and raising one, on their page. */
import type { Bills, PatientSummary } from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { BillForm } from './BillForm.tsx';
import { BillList } from './BillList.tsx';

export function BillsSection({
  patient,
  roles,
}: {
  patient: PatientSummary;
  roles: readonly StaffRole[];
}) {
  const { t } = useI18n();
  const words = t.billing;
  const { answer, problem, refresh } = useAnswer<Bills>('/api/billing/patient', {
    patientId: patient.id,
  });
  const [writing, setWriting] = useState(false);
  const [issued, setIssued] = useState<string>();

  return (
    <section aria-label={words.bills} className="flex flex-col gap-3">
      <h2 className="text-heading">{words.bills}</h2>
      {!answer && (
        <p className={problem ? 'text-warning' : 'text-muted'}>
          {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
        </p>
      )}
      {issued && <p role="status">{words.issued(issued)}</p>}
      {writing ? (
        <BillForm
          patient={patient}
          onIssued={(number) => {
            setWriting(false);
            setIssued(number);
            refresh();
          }}
          onDiscard={() => setWriting(false)}
        />
      ) : (
        answer &&
        allows(roles, BILLING_PERMISSIONS.issueBills) && (
          <Button
            className="self-start"
            onClick={() => {
              setIssued(undefined);
              setWriting(true);
            }}
          >
            {words.newBill}
          </Button>
        )
      )}
      {answer &&
        (answer.bills.length === 0 ? (
          <p className="text-muted">{words.nonePatient}</p>
        ) : (
          <BillList bills={answer.bills} label={words.bills} />
        ))}
    </section>
  );
}
