/** What stands in for a page that has not been answered yet. */
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import type { Problem } from '../patients/useAnswer.ts';

export function Waiting({ problem, retry }: { problem: Problem | undefined; retry: () => void }) {
  const words = useI18n().t.visit;
  if (!problem) return <p className="text-muted">{words.loading}</p>;
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p>{problem === 'unreachable' ? words.unreachable : words.notFound}</p>
      <Button onClick={retry}>{words.retry}</Button>
    </div>
  );
}
