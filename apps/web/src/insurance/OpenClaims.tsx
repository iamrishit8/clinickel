/** Every claim still waiting for something, across patients. */
import type { OpenClaims as Answer } from '@clinickel/contracts';
import type { StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { useRefreshOnReturn } from '../billing/useRefreshOnReturn.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { ClaimCard } from './ClaimCard.tsx';

const nothing = {};

export function OpenClaims({ roles, active }: { roles: readonly StaffRole[]; active: boolean }) {
  const { t } = useI18n();
  const words = t.insurance;
  const { answer, problem, refresh } = useAnswer<Answer>(
    '/api/insurance/open',
    active ? nothing : undefined,
  );
  useRefreshOnReturn(active, refresh);

  return (
    <section aria-label={words.claims} className="flex flex-col gap-3">
      {problem && (
        <p className="text-warning">
          {problem === 'unreachable' ? words.needsHub : words.loadFailed}
        </p>
      )}
      {!answer ? (
        !problem && <p className="text-muted">{t.ui.loading}</p>
      ) : answer.claims.length === 0 ? (
        <p className="text-muted">{words.noOpenClaims}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {answer.claims.map((claim) => (
            <ClaimCard
              key={claim.id}
              claim={claim}
              today={answer.today}
              roles={roles}
              onChanged={refresh}
              heading="h2"
            />
          ))}
        </ul>
      )}
    </section>
  );
}
