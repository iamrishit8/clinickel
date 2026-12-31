import type { AuditCheck } from '@clinickel/contracts';
import { formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { get } from '../auth/api.ts';

type State = 'not_checked' | 'checking' | 'failed' | AuditCheck;

/** Says the log is whole only when the hub has just recomputed it. */
export function TamperCheck() {
  const { locale, t } = useI18n();
  const words = t.activity;
  const [state, setState] = useState<State>('not_checked');

  async function check() {
    setState('checking');
    try {
      setState(await get<AuditCheck>('/api/audit/check'));
    } catch {
      setState('failed');
    }
  }

  const message =
    state === 'not_checked'
      ? words.notChecked
      : state === 'checking'
        ? words.checking
        : state === 'failed'
          ? words.checkFailed
          : state.broken.length === 0
            ? words.intact(formatNumber(locale, state.entries))
            : words.broken(state.broken.slice(0, 5).join(', '));
  const bad = typeof state === 'object' && state.broken.length > 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p role="status" className={bad ? 'text-danger' : 'text-muted'}>
        {message}
      </p>
      <Button disabled={state === 'checking'} onClick={() => void check()}>
        {words.check}
      </Button>
    </div>
  );
}
