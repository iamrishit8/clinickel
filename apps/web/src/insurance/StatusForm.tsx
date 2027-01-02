import {
  MAX_BILL_PAISE,
  MAX_CLAIM_NOTE,
  MAX_POLICY_NUMBER,
  type Claim,
  type ClaimStatus,
} from '@clinickel/contracts';
import {
  needsClaimAmount,
  needsClaimNote,
  nextStatuses,
  paiseFromRupees,
  rupeesFromPaise,
} from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { SelectField, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { SaveForm } from './SaveForm.tsx';

export function StatusForm({
  claim,
  today,
  onSaved,
  onDiscard,
}: {
  claim: Claim;
  today: string;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const words = t.insurance;
  const [status, setStatus] = useState<ClaimStatus | ''>('');
  const [date, setDate] = useState(today);
  const approved = claim.history.findLast((one) => one.amountPaise !== null)?.amountPaise;
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState(
    claim.history.findLast((one) => one.reference !== null)?.reference ?? '',
  );
  const [note, setNote] = useState('');

  const money = status !== '' && needsClaimAmount(status);
  const paise = paiseFromRupees(amount, MAX_BILL_PAISE) || undefined;
  const tooMuch = paise !== undefined && paise > claim.claimedPaise;
  const why = status !== '' && needsClaimNote(claim.status, status);
  const ready =
    status !== '' &&
    date !== '' &&
    date <= today &&
    (!money || (paise !== undefined && !tooMuch)) &&
    (note.trim() === '' ? !why : note.trim().length >= 3);

  return (
    <SaveForm
      title={words.update}
      help={words.updateHelp}
      confirm={words.saveStatus}
      path="/api/insurance/status"
      body={
        ready
          ? {
              claimId: claim.id,
              seen: claim.status,
              status,
              date,
              amountPaise: money ? paise : undefined,
              reference: reference.trim() || undefined,
              note: note.trim() || undefined,
            }
          : undefined
      }
      onSaved={onSaved}
      onDiscard={onDiscard}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={words.newStatus}
          value={status}
          onChange={(event) => {
            const next = event.target.value as ClaimStatus;
            setStatus(next);
            // What was approved is what is expected to be paid.
            setAmount(next === 'paid' && approved ? rupeesFromPaise(approved) : '');
          }}
          placeholder={words.chooseStatus}
          options={nextStatuses(claim.status).map((value) => ({
            value,
            label: words.statuses[value],
          }))}
        />
        <TextField
          label={words.happenedOn}
          type="date"
          max={today}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
        {money && (
          <TextField
            label={status === 'paid' ? words.paidAmount : words.approvedAmount}
            inputMode="decimal"
            autoComplete="off"
            error={(amount.trim() && !paise) || tooMuch ? t.payments.badAmount : undefined}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        )}
        <TextField
          label={words.reference}
          autoComplete="off"
          maxLength={MAX_POLICY_NUMBER}
          value={reference}
          onChange={(event) => setReference(event.target.value)}
        />
        <TextField
          label={why ? words.why : words.note}
          autoComplete="off"
          maxLength={MAX_CLAIM_NOTE}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
    </SaveForm>
  );
}
