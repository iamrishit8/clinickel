/** What has not reached the hub yet: said on every screen, and dealt with here. */
import type { PatientMatch, PatientSummary } from '@clinickel/contracts';
import { NOTE_SECTIONS, PATIENT_LANGUAGES } from '@clinickel/contracts';
import { formatDate, formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { valuesInWords } from '../vitals/describe.ts';
import { Button, ConfirmDialog, Dialog } from '@clinickel/ui';
import { useState } from 'react';
import { post } from '../auth/api.ts';
import { showPhone } from '../patients/describe.ts';
import { detailsOf } from '../patients/details.ts';
import { PatientList } from '../patients/PatientList.tsx';
import { jpegAddress } from '../patients/paper/picture.ts';
import { InkSheet } from '../patients/ink/InkSheet.tsx';
import { PrescriptionLines } from '../prescriptions/PrescriptionLines.tsx';
import { patientHref } from '../shell/routes.ts';
import { prescriptions } from './prescriptions.ts';
import { isStuck } from './drafts.ts';
import { ink } from './ink.ts';
import { notes } from './notes.ts';
import { useOutbox } from './outbox.ts';
import {
  device,
  isPageEntry,
  isPatientEntry,
  isVitalsEntry,
  type VitalsEntry,
  type Entry,
  type InkDraft,
  type NoteDraft,
  type PageEntry,
  type PatientEntry,
  type PrescriptionDraft,
} from './store.ts';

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

/** Vital signs measured while the hub was away. */
function VitalsItem({ entry }: { entry: VitalsEntry }) {
  const { locale, t } = useI18n();
  const words = t.device;
  const { send } = useOutbox();
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2">
      <p className="font-medium">
        {words.newVitals}: <span className="ck-user-text">{entry.label}</span>
      </p>
      <p>{valuesInWords(locale, t, entry.body)}</p>
      <p className="text-muted">{words.savedAt(formatDateTime(locale, new Date(entry.madeAt)))}</p>
      {entry.status === 'refused' && (
        <p className="text-danger">
          {entry.code === 'forbidden' ? words.reasons.forbidden : words.reasons.other}
        </p>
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

/** A photo of paper taken while the hub was away. */
function PageItem({ entry, onOpen }: { entry: PageEntry; onOpen: () => void }) {
  const { locale, t } = useI18n();
  const words = t.device;
  const { send } = useOutbox();
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2">
      <p className="font-medium">
        {words.page}: <span className="ck-user-text">{entry.label}</span>
      </p>
      <p className="text-muted">{words.savedAt(formatDateTime(locale, new Date(entry.madeAt)))}</p>
      <img
        src={jpegAddress(entry.body.image)}
        alt={words.page}
        className="max-h-48 max-w-full self-start rounded-md"
      />
      {entry.status === 'refused' && (
        <p className="text-danger">
          {entry.code === 'forbidden' ? words.reasons.forbidden : words.reasons.pageRefused}
        </p>
      )}
      <div className="flex flex-col items-start gap-2">
        <a href={patientHref(entry.body.patientId)} onClick={onOpen} className="underline">
          {words.openRecord}
        </a>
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

/** A visit note the hub does not have. All of it is shown, so that nothing need be lost. */
function NoteItem({ draft, onOpen }: { draft: NoteDraft; onOpen: () => void }) {
  const { locale, t } = useI18n();
  const words = t.device;
  const reason =
    draft.code === 'conflict'
      ? words.reasons.noteClash
      : draft.code === 'validation_failed'
        ? words.reasons.noteOld
        : draft.code === 'forbidden'
          ? words.reasons.forbidden
          : words.reasons.other;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2">
      <p className="font-medium">
        {words.visitNote}: <span className="ck-user-text">{draft.patientName}</span>
      </p>
      <p className="text-muted">{formatDate(locale, draft.date)}</p>
      <dl>
        {NOTE_SECTIONS.filter((section) => draft.text[section]).map((section) => (
          <div key={section}>
            <dt className="text-muted">{t.clinical.sections[section]}</dt>
            <dd className="ck-user-text whitespace-pre-wrap">{draft.text[section]}</dd>
          </div>
        ))}
      </dl>
      {draft.status === 'refused' && <p className="text-danger">{reason}</p>}
      <div className="flex flex-col items-start gap-2">
        <a href={patientHref(draft.patientId)} onClick={onOpen} className="underline">
          {words.openRecord}
        </a>
        <ConfirmDialog
          title={words.discardTitle}
          description={words.discardHelp(draft.patientName)}
          confirmLabel={words.discard}
          destructive
          trigger={<Button variant="quiet">{words.discard}</Button>}
          onConfirm={() => void notes.discard(device, draft.id)}
        />
      </div>
    </li>
  );
}

/** A prescription the hub does not have. All of it is shown, so that nothing need be lost. */
function PrescriptionItem({ draft, onOpen }: { draft: PrescriptionDraft; onOpen: () => void }) {
  const { locale, t } = useI18n();
  const words = t.device;
  const reason =
    draft.code === 'conflict'
      ? words.reasons.prescriptionClash
      : draft.code === 'validation_failed'
        ? words.reasons.prescriptionRefused
        : draft.code === 'forbidden'
          ? words.reasons.forbidden
          : words.reasons.other;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2">
      <p className="font-medium">
        {words.prescription}: <span className="ck-user-text">{draft.patientName}</span>
      </p>
      <p className="text-muted">{formatDate(locale, draft.date)}</p>
      <PrescriptionLines prescription={draft.text} />
      {draft.status === 'refused' && <p className="text-danger">{reason}</p>}
      <div className="flex flex-col items-start gap-2">
        <a href={patientHref(draft.patientId)} onClick={onOpen} className="underline">
          {words.openRecord}
        </a>
        <ConfirmDialog
          title={words.discardTitle}
          description={words.discardHelp(draft.patientName)}
          confirmLabel={words.discard}
          destructive
          trigger={<Button variant="quiet">{words.discard}</Button>}
          onConfirm={() => void prescriptions.discard(device, draft.id)}
        />
      </div>
    </li>
  );
}

/** Handwriting the hub does not have, as it was drawn. */
function InkItem({ draft, onOpen }: { draft: InkDraft; onOpen: () => void }) {
  const { locale, t } = useI18n();
  const words = t.device;
  const reason =
    draft.code === 'validation_failed'
      ? words.reasons.inkRefused
      : draft.code === 'forbidden'
        ? words.reasons.forbidden
        : words.reasons.other;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2">
      <p className="font-medium">
        {words.ink}: <span className="ck-user-text">{draft.patientName}</span>
      </p>
      <p className="text-muted">{formatDate(locale, draft.date)}</p>
      <InkSheet aria-label={words.ink} strokes={draft.text} />
      {draft.status === 'refused' && <p className="text-danger">{reason}</p>}
      <div className="flex flex-col items-start gap-2">
        <a href={patientHref(draft.patientId)} onClick={onOpen} className="underline">
          {words.openRecord}
        </a>
        <ConfirmDialog
          title={words.discardTitle}
          description={words.discardHelp(draft.patientName)}
          confirmLabel={words.discard}
          destructive
          trigger={<Button variant="quiet">{words.discard}</Button>}
          onConfirm={() => void ink.discard(device, draft.id)}
        />
      </div>
    </li>
  );
}

export function OutboxBanner() {
  const { t } = useI18n();
  const words = t.device;
  const {
    entries,
    others: otherEntries,
    notes: noteDrafts,
    otherNotes,
    scripts,
    otherScripts,
    ink: inkDrafts,
    otherInk,
    send,
  } = useOutbox();
  const [open, setOpen] = useState(false);
  // A note being typed is on its way; only one that is stuck is spoken of.
  const stuck = noteDrafts.filter(isStuck);
  const stuckScripts = scripts.filter(isStuck);
  const stuckInk = inkDrafts.filter(isStuck);
  const held = [...entries, ...stuck, ...stuckScripts, ...stuckInk];
  const others = [...otherEntries, ...otherNotes, ...otherScripts, ...otherInk];
  const refused = held.filter((one) => one.status === 'refused').length;
  const waiting = held.length - refused;
  const names = [...new Set(others.map((entry) => entry.staffName))].join(', ');
  // The live region is always there, so a screen reader hears entries wait and go.
  return (
    <div role="status">
      {(held.length > 0 || others.length > 0 || open) && (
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
            {...(held.length > 0 && {
              trigger: <Button variant="quiet">{words.review}</Button>,
            })}
          >
            {held.length === 0 ? (
              <p>{words.none}</p>
            ) : (
              <>
                <ul aria-label={words.title} className="flex flex-col gap-2">
                  {entries.map((entry) =>
                    isPatientEntry(entry) ? (
                      <Item key={entry.key} entry={entry} onOpen={() => setOpen(false)} />
                    ) : isVitalsEntry(entry) ? (
                      <VitalsItem key={entry.key} entry={entry} />
                    ) : isPageEntry(entry) ? (
                      <PageItem key={entry.key} entry={entry} onOpen={() => setOpen(false)} />
                    ) : (
                      <TokenItem key={entry.key} entry={entry} />
                    ),
                  )}
                  {stuck.map((draft) => (
                    <NoteItem key={draft.id} draft={draft} onOpen={() => setOpen(false)} />
                  ))}
                  {stuckScripts.map((draft) => (
                    <PrescriptionItem key={draft.id} draft={draft} onOpen={() => setOpen(false)} />
                  ))}
                  {stuckInk.map((draft) => (
                    <InkItem key={draft.id} draft={draft} onOpen={() => setOpen(false)} />
                  ))}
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
