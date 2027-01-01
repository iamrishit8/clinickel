/** What has not reached the hub yet: said on every screen, and dealt with here. */
import type { PatientMatch, PatientSummary } from '@clinickel/contracts';
import { PATIENT_LANGUAGES } from '@clinickel/contracts';
import { formatDate, formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, Dialog } from '@clinickel/ui';
import { useState } from 'react';
import { post } from '../auth/api.ts';
import { showPhone } from '../patients/describe.ts';
import { detailsOf } from '../patients/details.ts';
import { PatientList } from '../patients/PatientList.tsx';
import { patientHref } from '../shell/routes.ts';
import { useOutbox } from './outbox.ts';
import { device, isPatientEntry, type Entry, type PatientEntry } from './store.ts';

/** A registration refused as a duplicate: who the hub means, and the way past for someone else. */
function Matches({ entry, onOpen }: { entry: PatientEntry; onOpen: () => void }) {
  const { t } = useI18n();
  const { send } = useOutbox();
  const [matches, setMatches] = useState<PatientSummary[]>();
  const [failed, setFailed] = useState(false);

  async function look() {
    setFailed(false);
    try {
      const found = await post<{ matches: PatientMatch[] }>(
        '/api/patients/existing',
        detailsOf(entry.body),
      );
      setMatches(
        found.matches.filter((one) => one.strength === 'likely').map((one) => one.patient),
      );
    } catch {
      setFailed(true);
    }
  }

  if (!matches) {
    return (
      <>
        {failed && <p className="text-danger">{t.device.matchesFailed}</p>}
        <Button onClick={() => void look()}>{t.device.showMatches}</Button>
      </>
    );
  }
  return (
    <>
      <PatientList label={t.patients.mayExist} patients={matches} onOpen={onOpen} />
      <Button
        onClick={() => {
          const ids = matches.map((one) => one.id);
          void device.separate(entry.seq, ids).then(send);
        }}
      >
        {t.patients.registerAnyway}
      </Button>
    </>
  );
}

/** A token asked for while the hub was away. It has no number until the hub gives one. */
function TokenItem({ entry }: { entry: Extract<Entry, { path: '/api/queue/check-in' }> }) {
  const { locale, t } = useI18n();
  const words = t.device;
  const { send } = useOutbox();
  const reason =
    entry.code === 'conflict'
      ? words.reasons.noToken
      : entry.code === 'validation_failed'
        ? words.reasons.dayPassed
        : entry.code === 'forbidden'
          ? words.reasons.forbidden
          : words.reasons.other;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2">
      <p className="font-medium">
        {words.newToken}: <span className="ck-user-text">{entry.label}</span>
      </p>
      <p className="text-muted">{words.savedAt(formatDateTime(locale, new Date(entry.madeAt)))}</p>
      {entry.status === 'refused' ? (
        <p className="text-danger">{reason}</p>
      ) : (
        <p className="text-warning">{words.noNumberYet}</p>
      )}
      <div className="flex flex-col items-start gap-2">
        {entry.status === 'refused' && (
          <Button onClick={() => void device.retry(entry.seq).then(send)}>{words.retry}</Button>
        )}
        <ConfirmDialog
          title={words.discardTitle}
          description={words.discardHelp(entry.label)}
          confirmLabel={words.discard}
          destructive
          trigger={<Button variant="quiet">{words.discard}</Button>}
          onConfirm={() => void device.discard(entry.seq)}
        />
      </div>
    </li>
  );
}

function Item({ entry, onOpen }: { entry: PatientEntry; onOpen: () => void }) {
  const { locale, t } = useI18n();
  const words = t.device;
  const { send } = useOutbox();
  const { body } = entry;
  const registering = entry.path === '/api/patients/register';
  const duplicate = registering && entry.code === 'conflict';
  const reason = duplicate
    ? words.reasons.duplicate
    : entry.code === 'conflict'
      ? words.reasons.changed
      : entry.code === 'forbidden'
        ? words.reasons.forbidden
        : words.reasons.other;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2">
      <p className="font-medium">
        {registering ? words.newPatient : words.edit}:{' '}
        <span className="ck-user-text">{body.fullName}</span>
      </p>
      {/* Everything typed, so that nothing is lost if it must be entered again. */}
      <p className="text-muted">
        {[
          showPhone(body.phone),
          t.patients.sexes[body.sex],
          body.dateOfBirth && formatDate(locale, body.dateOfBirth),
          PATIENT_LANGUAGES[body.preferredLanguage],
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="text-muted">{words.savedAt(formatDateTime(locale, new Date(entry.madeAt)))}</p>
      {entry.status === 'refused' ? (
        <p className="text-danger">{reason}</p>
      ) : (
        registering && <p className="text-warning">{words.notChecked}</p>
      )}
      <div className="flex flex-col items-start gap-2">
        {entry.status === 'refused' && duplicate && <Matches entry={entry} onOpen={onOpen} />}
        {body.patientId && (
          <a href={patientHref(body.patientId)} onClick={onOpen} className="underline">
            {words.openRecord}
          </a>
        )}
        {entry.status === 'refused' && !duplicate && (
          <Button onClick={() => void device.retry(entry.seq).then(send)}>{words.retry}</Button>
        )}
        <ConfirmDialog
          title={words.discardTitle}
          description={words.discardHelp(body.fullName)}
          confirmLabel={words.discard}
          destructive
          trigger={<Button variant="quiet">{words.discard}</Button>}
          onConfirm={() => void device.discard(entry.seq)}
        />
      </div>
    </li>
  );
}

export function OutboxBanner() {
  const { t } = useI18n();
  const words = t.device;
  const { entries, others, send } = useOutbox();
  const [open, setOpen] = useState(false);
  const refused = entries.filter((entry) => entry.status === 'refused').length;
  const waiting = entries.length - refused;
  const names = [...new Set(others.map((entry) => entry.staffName))].join(', ');
  // The live region is always there, so a screen reader hears entries wait and go.
  return (
    <div role="status">
      {(entries.length > 0 || others.length > 0 || open) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-1">
          <p className={refused > 0 ? 'text-danger' : 'text-warning'}>
            {[
              refused > 0 && words.refused(refused),
              waiting > 0 && words.waiting(waiting),
              others.length > 0 && words.others(others.length, names),
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
          <Dialog
            title={words.title}
            description={words.help}
            open={open}
            onOpenChange={setOpen}
            {...(entries.length > 0 && {
              trigger: <Button variant="quiet">{words.review}</Button>,
            })}
          >
            {entries.length === 0 ? (
              <p>{words.none}</p>
            ) : (
              <>
                <ul aria-label={words.title} className="flex flex-col gap-2">
                  {entries.map((entry) =>
                    isPatientEntry(entry) ? (
                      <Item key={entry.key} entry={entry} onOpen={() => setOpen(false)} />
                    ) : (
                      <TokenItem key={entry.key} entry={entry} />
                    ),
                  )}
                </ul>
                {waiting > 0 && <Button onClick={send}>{words.sendNow}</Button>}
              </>
            )}
          </Dialog>
        </div>
      )}
    </div>
  );
}
