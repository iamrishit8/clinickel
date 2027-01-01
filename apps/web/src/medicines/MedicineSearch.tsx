/** Finding a medicine in the catalogue by brand or salt. The prescription writer picks with this. */
import {
  MAX_MEDICINE_SEARCH,
  type MedicineMatch,
  type MedicineSearchAnswer,
} from '@clinickel/contracts';
import { describeSalts } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SearchPicker, ToneBadge } from '@clinickel/ui';
import { useState } from 'react';
import { useAnswer } from '../patients/useAnswer.ts';

export function MedicineSearch({
  onPick,
  onTyped,
}: {
  onPick: (medicine: MedicineMatch) => void;
  /** Where given, what was typed can be taken as it stands, matched or not. */
  onTyped?: (name: string) => void;
}) {
  const { t } = useI18n();
  const words = t.medicines;
  const [query, setQuery] = useState('');
  const text = query.trim();
  const { answer, problem } = useAnswer<MedicineSearchAnswer>(
    '/api/medicines/search',
    text.length >= 2 ? { text } : undefined,
  );
  const results = answer?.results ?? [];

  const status =
    text.length < 2
      ? undefined
      : problem === 'unreachable'
        ? words.searchUnreachable
        : problem
          ? t.access.failed
          : !answer
            ? words.searching
            : results.length === 0
              ? words.noMatch
              : answer.more
                ? words.more
                : words.found(results.length);

  const picker = (
    <SearchPicker<MedicineMatch>
      label={words.search}
      hint={words.searchHint}
      maxLength={MAX_MEDICINE_SEARCH}
      query={query}
      onQueryChange={setQuery}
      items={results}
      itemKey={(medicine) => medicine.id}
      itemLabel={(medicine) => medicine.brand ?? describeSalts(medicine.salts)}
      // A respelt word may have found a different medicine with a similar name.
      pickFirst={results[0]?.exact ?? false}
      status={status}
      onPick={onPick}
      renderItem={(medicine) => (
        <>
          <span className="ck-user-text font-medium">
            {medicine.brand ?? describeSalts(medicine.salts)}
            <span className="font-normal text-muted"> · {words.forms[medicine.form]}</span>
          </span>
          <span className="ck-user-text">
            {medicine.brand ? describeSalts(medicine.salts) : words.noBrand}
          </span>
          {(!medicine.exact ||
            (medicine.source === 'reference' && answer?.reference?.demonstration)) && (
            <span className="flex flex-wrap gap-1">
              {!medicine.exact && <ToneBadge tone="warning" label={words.respelt} />}
              {medicine.source === 'reference' && answer?.reference?.demonstration && (
                <ToneBadge tone="info" label={words.demo} />
              )}
            </span>
          )}
        </>
      )}
    />
  );

  return (
    <div className="flex flex-col gap-2">
      {picker}
      {onTyped && text.length >= 2 && (
        <Button className="self-start" onClick={() => onTyped(text)}>
          {words.useTyped(text)}
        </Button>
      )}
    </div>
  );
}
