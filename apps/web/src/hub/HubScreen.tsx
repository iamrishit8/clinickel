/**
 * The owner's view of the clinic hub: add a device, see how the hub is doing, sign a device out.
 * In the cloud it instead says which clinic computers may sync.
 */
import type { HubHealth, Identity } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, DataView, type DataState } from '@clinickel/ui';
import { useState } from 'react';
import { get } from '../auth/api.ts';
import { Devices } from '../auth/Devices.tsx';
import type { SessionControls } from '../auth/session.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { CloudHubs } from './CloudHubs.tsx';
import { Health } from './Health.tsx';
import { Pairing } from './Pairing.tsx';

export function HubScreen({
  identity,
  controls,
}: {
  identity: Identity;
  controls: SessionControls;
}) {
  const { t } = useI18n();
  const words = t.hubScreen;
  // Read when asked, not on a timer: what is shown says when it was read.
  const { answer, problem, refresh } = useAnswer<HubHealth>('/api/hubs/health', {}, get<HubHealth>);
  const [asked, setAsked] = useState(0);

  const why = problem === 'unreachable' ? t.access.unreachable : undefined;
  const state: DataState<HubHealth> = answer
    ? { status: 'ready', data: answer, ...(problem && { savedCopy: words.savedCopy }) }
    : problem
      ? { status: 'error', title: words.loadFailed, ...(why && { description: why }) }
      : { status: 'loading' };
  const again = () => {
    refresh();
    setAsked((times) => times + 1);
  };
  const cloud = answer?.server === 'cloud';

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="health" className="flex flex-col gap-3">
        <h2 id="health" className="text-heading">
          {cloud ? words.cloudHealth : words.health}
        </h2>
        <Button className="self-start" onClick={again}>
          {words.refresh}
        </Button>
        <DataView state={state} isEmpty={() => false} empty={{ title: '' }} onRetry={again}>
          {(health) => <Health health={health} />}
        </DataView>
      </section>
      {answer?.machine && (
        <section aria-labelledby="pairing" className="flex flex-col gap-3">
          <h2 id="pairing" className="text-heading">
            {words.pairing}
          </h2>
          <Pairing offer={answer.machine.pairing} />
        </section>
      )}
      {cloud && <CloudHubs clinicId={identity.clinicId} />}
      {/* Read again with the rest, so a device just added shows. */}
      <Devices key={asked} identity={identity} controls={controls} heading="h2" />
    </div>
  );
}
