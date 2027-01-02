/**
 * Today's discounts over a role's limit. The owner approves or refuses them, on a phone as well as
 * at a desk; the desk then issues the approved bill.
 */
import type { DiscountRequest, DiscountRequests as Answer } from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatDateTime, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useEffect, useState } from 'react';
import { ApiError, get } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { useDiscountsWaiting } from './useDiscountsWaiting.ts';

const nothing = {};
const read = (path: string) => get<Answer>(path);

function Request({
  request,
  roles,
  onDone,
  onChanged,
}: {
  request: DiscountRequest;
  roles: readonly StaffRole[];
  onDone: (message: string | undefined) => void;
  onChanged: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.discounts;
  const money = (paise: number) => formatMoney(locale, paise);
  const send = useRepeatablePost();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function act<Result>(path: string, body: object, said: (result: Result) => string) {
    setPending(true);
    setError(undefined);
    onDone(undefined);
    try {
      const { result } = await send<{ result: Result }>(path, body);
      onDone(said(result));
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.needsHub
          : code === 'conflict'
            ? words.changed
            : words.failed,
      );
    } finally {
      setPending(false);
      onChanged();
    }
  }

  const decide = (approve: boolean) =>
    void act('/api/billing/discounts/decide', { requestId: request.id, approve }, () =>
      approve ? words.approvedFor(request.patientName) : words.refusedFor(request.patientName),
    );

  return (
    <li className="flex flex-col gap-1 border-t border-border pt-2">
      <p className="flex flex-wrap justify-between gap-x-3">
        <span className="ck-user-text font-medium">{request.patientName}</span>
        <span className={request.state === 'waiting' ? 'text-warning' : 'text-muted'}>
          {request.state === 'billed'
            ? words.billed(request.billNumber ?? '')
            : words.states[request.state]}
        </span>
      </p>
      <p>
        {words.sum(money(request.discountPaise), money(request.grossPaise))}
        {' · '}
        {words.toPay(money(request.grossPaise - request.discountPaise))}
      </p>
      <p className="ck-user-text text-muted">{request.items.join(', ')}</p>
      <p className="ck-user-text">{words.because(request.reason)}</p>
      <p className="text-muted">
        {[
          request.askedBy,
          formatDateTime(locale, new Date(request.askedAt)),
          request.decidedBy && words.answeredBy(request.decidedBy),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {request.state === 'waiting' && allows(roles, BILLING_PERMISSIONS.decideDiscount) && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            disabled={pending}
            aria-label={words.approveFor(request.patientName)}
            onClick={() => decide(true)}
          >
            {words.approve}
          </Button>
          <Button
            variant="quiet"
            disabled={pending}
            aria-label={words.refuseFor(request.patientName)}
            onClick={() => decide(false)}
          >
            {words.refuse}
          </Button>
        </div>
      )}
      {request.state === 'approved' && allows(roles, BILLING_PERMISSIONS.issueBills) && (
        <Button
          variant="primary"
          className="self-start"
          disabled={pending}
          onClick={() =>
            void act<{ number: string }>(
              '/api/billing/discounts/issue',
              { requestId: request.id },
              ({ number }) => t.billing.issued(number),
            )
          }
        >
          {words.issueFor(request.patientName)}
        </Button>
      )}
    </li>
  );
}

export function DiscountRequests({
  roles,
  asked,
  onChanged,
}: {
  roles: readonly StaffRole[];
  /** Goes up when this screen has just asked for one. */
  asked: number;
  /** A bill may have been issued. */
  onChanged: () => void;
}) {
  const words = useI18n().t.discounts;
  const { answer, refresh } = useAnswer<Answer>('/api/billing/discounts', nothing, read);
  const [done, setDone] = useState<string>();
  // The list names patients, so it is read again only when the counts move.
  const { stamp } = useDiscountsWaiting();
  useEffect(() => {
    if (stamp || asked) refresh();
  }, [stamp, asked, refresh]);

  if (!answer || (answer.requests.length === 0 && !done)) return null;
  return (
    <section
      aria-label={words.title}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="text-heading">{words.title}</h2>
      {done && <p role="status">{done}</p>}
      <ul className="flex flex-col gap-3">
        {answer.requests.map((request) => (
          <Request
            key={request.id}
            request={request}
            roles={roles}
            onDone={setDone}
            onChanged={() => {
              refresh();
              onChanged();
            }}
          />
        ))}
      </ul>
    </section>
  );
}
