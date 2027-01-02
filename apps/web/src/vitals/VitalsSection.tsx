/**
 * Vital signs on a patient's page: recording, the latest of each, the trend, a child's growth and
 * every reading. Without the hub, recording still works and what waits is shown.
 */
import type { PatientSummary, VitalReading, VitalsAnswer } from '@clinickel/contracts';
import { todayInIndia } from '@clinickel/core';
import { formatDate, formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, Dialog, Table, useToast } from '@clinickel/ui';
import { useEffect, useRef, useState } from 'react';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { useOutbox } from '../device/outbox.ts';
import { isVitalsEntry } from '../device/store.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { seriesText, valuesInWords, VITAL_SERIES } from './describe.ts';
import { Growth } from './Growth.tsx';
import { Trend } from './Trend.tsx';
import { VitalsForm } from './VitalsForm.tsx';

/** The newest reading of each measure, each with its own date. */
function Latest({ readings }: { readings: readonly VitalReading[] }) {
  const { locale, t } = useI18n();
  const words = t.vitals;
  const latest = VITAL_SERIES.flatMap((series) => {
    for (const one of readings) {
      const text = seriesText(locale, t, series, one.values);
      if (text) return [{ series, text, takenAt: one.takenAt }];
    }
    return [];
  });
  return (
    <ul aria-label={words.latest} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {latest.map((one) => (
        <li key={one.series} className="rounded-lg border border-border bg-surface px-3 py-2">
          <p className="font-medium">{one.text}</p>
          <p className="text-muted">{formatDate(locale, todayInIndia(new Date(one.takenAt)))}</p>
        </li>
      ))}
    </ul>
  );
}

function History({
  readings,
  onRemoved,
}: {
  readings: readonly VitalReading[];
  onRemoved: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.vitals;
  const toast = useToast();
  const send = useRepeatablePost();
  const when = (one: VitalReading) => formatDateTime(locale, new Date(one.takenAt));
  async function remove(readingId: string) {
    try {
      await send('/api/vitals/strike', { readingId });
      toast.show({ tone: 'success', title: words.removed });
    } catch {
      toast.show({ tone: 'danger', title: words.notRemoved });
    }
    onRemoved();
  }
  return (
    <details>
      <summary className="min-h-control cursor-pointer content-center underline">
        {words.history}
      </summary>
      <Table
        caption={words.history}
        hideCaption
        rows={[...readings]}
        rowKey={(one) => one.id}
        columns={[
          { key: 'when', header: words.when, cell: when },
          {
            key: 'values',
            header: words.readings,
            cell: (one) => valuesInWords(locale, t, one.values),
          },
          { key: 'by', header: words.by, cell: (one) => one.recordedBy ?? '' },
          {
            key: 'remove',
            header: words.remove,
            cell: (one) => (
              <ConfirmDialog
                title={words.removeTitle}
                description={words.removeHelp}
                confirmLabel={words.remove}
                destructive
                trigger={
                  <Button variant="quiet" aria-label={words.removeNamed(when(one))}>
                    {words.remove}
                  </Button>
                }
                onConfirm={() => void remove(one.id)}
              />
            ),
          },
        ]}
      />
    </details>
  );
}

export function VitalsSection({ patient }: { patient: PatientSummary }) {
  const { locale, t } = useI18n();
  const words = t.vitals;
  const { entries, sent } = useOutbox();
  const { answer, problem, refresh } = useAnswer<VitalsAnswer>('/api/vitals/read', {
    patientId: patient.id,
  });
  const [open, setOpen] = useState(false);

  // Entries have reached the hub since this was read.
  const read = useRef(sent);
  useEffect(() => {
    if (read.current === sent) return;
    read.current = sent;
    refresh();
  }, [sent, refresh]);

  const waiting = entries
    .filter(isVitalsEntry)
    .filter((entry) => entry.body.patientId === patient.id);
  const readings = answer?.readings ?? [];

  return (
    <section aria-label={words.title} className="flex flex-col gap-3">
      <h2 className="text-heading">{words.title}</h2>
      <Dialog
        title={words.record}
        open={open}
        onOpenChange={setOpen}
        trigger={<Button className="self-start">{words.record}</Button>}
      >
        <VitalsForm
          patient={patient}
          connected={problem !== 'unreachable'}
          onDone={() => setOpen(false)}
        />
      </Dialog>

      {waiting.length > 0 && (
        <ul aria-label={words.waiting} className="flex flex-col gap-1">
          {waiting.map((entry) => (
            <li key={entry.key} className="text-warning">
              {words.waiting}: {valuesInWords(locale, t, entry.body)} ·{' '}
              {formatDateTime(locale, new Date(entry.body.takenAt))}
            </li>
          ))}
        </ul>
      )}

      {problem === 'unreachable' && <p className="text-warning">{words.needsHub}</p>}
      {problem && problem !== 'unreachable' && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-danger">{words.loadFailed}</p>
          <Button onClick={refresh}>{t.ui.retry}</Button>
        </div>
      )}
      {answer && readings.length === 0 && <p className="text-muted">{words.none}</p>}
      {readings.length > 0 && (
        <>
          <Latest readings={readings} />
          <Trend readings={readings} />
        </>
      )}
      {answer && <Growth patient={patient} readings={readings} />}
      {readings.length > 0 && <History readings={readings} onRemoved={refresh} />}
    </section>
  );
}
