/**
 * The catalogue on the doctor's Consultations screen: look a medicine up, and keep the clinic's own
 * list. Read from the hub; nothing of it is stored on the device.
 */
import type { ClinicMedicines, Medicine } from '@clinickel/contracts';
import { describeSalts, MEDICINE_PERMISSIONS as may, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import {
  Button,
  ConfirmDialog,
  DataView,
  ToneBadge,
  useToast,
  type DataState,
} from '@clinickel/ui';
import { useState } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { AddMedicine } from './AddMedicine.tsx';
import { MedicineSearch } from './MedicineSearch.tsx';

const nameOf = (medicine: Medicine) => medicine.brand ?? describeSalts(medicine.salts);

function Details({ medicine }: { medicine: Medicine }) {
  const words = useI18n().t.medicines;
  return (
    <span className="flex min-w-0 flex-col">
      <span className="ck-user-text font-medium">{nameOf(medicine)}</span>
      <span className="ck-user-text">
        {medicine.brand ? describeSalts(medicine.salts) : words.noBrand}
      </span>
      <span className="text-muted">
        {words.forms[medicine.form]} · {words.sources[medicine.source]}
      </span>
    </span>
  );
}

export function MedicinesScreen({ roles }: { roles: readonly StaffRole[] }) {
  const { t } = useI18n();
  const words = t.medicines;
  const send = useRepeatablePost();
  const toast = useToast();
  const [picked, setPicked] = useState<Medicine>();
  const { answer, problem, refresh } = useAnswer<ClinicMedicines>('/api/medicines/own', {});

  async function remove(medicine: Medicine) {
    try {
      await send('/api/medicines/remove', { medicineId: medicine.id });
      toast.show({ tone: 'success', title: words.removed });
      if (picked?.id === medicine.id) setPicked(undefined);
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      toast.show({
        tone: 'danger',
        title: code === 'unreachable' ? words.notSaved : t.access.failed,
      });
      if (code !== 'conflict') return;
    }
    refresh();
  }

  const state: DataState<Medicine[]> = answer
    ? { status: 'ready', data: answer.medicines }
    : problem
      ? { status: 'error', title: words.unreachable }
      : { status: 'loading' };

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <section aria-label={words.title} className="flex flex-col gap-3">
        <h2 className="text-heading">{words.title}</h2>
        {answer && !answer.reference && <p className="text-warning">{words.noDatabase}</p>}
        {answer?.reference?.demonstration && (
          <p>
            <ToneBadge tone="warning" label={words.demoWarning} />
          </p>
        )}
        <MedicineSearch onPick={setPicked} />
        {picked && (
          <div
            role="group"
            aria-label={words.picked}
            className="rounded-lg border border-border bg-surface px-3 py-2"
          >
            <Details medicine={picked} />
          </div>
        )}
      </section>
      <section aria-label={words.own} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-heading">{words.own}</h2>
          {allows(roles, may.addMedicine) && <AddMedicine onAdded={refresh} />}
        </div>
        {answer && problem && <p className="text-warning">{words.stale}</p>}
        <DataView
          state={state}
          isEmpty={(medicines) => medicines.length === 0}
          empty={{ title: words.none, description: words.noneHelp }}
          onRetry={refresh}
        >
          {(medicines) => (
            <ul aria-label={words.own} className="flex flex-col gap-2">
              {medicines.map((medicine) => (
                <li
                  key={medicine.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                >
                  <Details medicine={medicine} />
                  {allows(roles, may.removeMedicine) && (
                    <ConfirmDialog
                      title={words.removeTitle(nameOf(medicine))}
                      description={words.removeHelp}
                      confirmLabel={words.remove}
                      destructive
                      trigger={
                        <Button aria-label={words.removeNamed(nameOf(medicine))}>
                          {words.remove}
                        </Button>
                      }
                      onConfirm={() => void remove(medicine)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </DataView>
      </section>
    </div>
  );
}
