/**
 * Recording one decision: who decides, in which language it was explained, and how they answered.
 * With the hub out of reach nothing is saved, and sending again cannot record it twice.
 */
import {
  PATIENT_LANGUAGES,
  type ConsentDecision,
  type ConsentMethod,
  type GuardianRelation,
  type PatientLanguage,
  type PatientSummary,
} from '@clinickel/contracts';
import {
  CONSENT_METHODS,
  CONSENT_NOTICES,
  GUARDIAN_RELATIONS,
  newId,
  NOTICE_VERSION,
  type AgeGroup,
  type ConsentPurpose,
} from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Checkbox, RadioGroup, SelectField, TextField, useToast } from '@clinickel/ui';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError, post } from '../auth/api.ts';

export function ConsentForm({
  decision,
  purpose,
  patient,
  age,
  onDone,
}: {
  decision: ConsentDecision;
  purpose: ConsentPurpose;
  patient: PatientSummary;
  age: AgeGroup;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const words = t.consent;
  const toast = useToast();
  const giving = decision === 'given';
  const [language, setLanguage] = useState<PatientLanguage>(patient.preferredLanguage);
  const [method, setMethod] = useState<ConsentMethod>('verbal');
  const [legalGuardian, setLegalGuardian] = useState(false);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  // The same decision sent again carries the same key.
  const sent = useRef({ body: '', key: '' });

  const minor = age === 'minor';
  const byGuardian = minor || legalGuardian;
  const noticeLanguage = language === 'hi' ? 'hi' : 'en';

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const chosen = minor ? relation : 'legal_guardian';
    if (byGuardian && (!name.trim() || !chosen)) return setError(words.needGuardian);
    const body = {
      patientId: patient.id,
      purpose,
      language,
      method,
      guardian: byGuardian ? { name, relation: chosen as GuardianRelation } : null,
      ...(giving && { noticeLanguage, noticeVersion: NOTICE_VERSION }),
    };
    const text = JSON.stringify(body);
    if (sent.current.body !== text) sent.current = { body: text, key: newId() };
    setPending(true);
    setError(undefined);
    try {
      await post(`/api/consent/${giving ? 'record' : 'withdraw'}`, body, sent.current.key);
      toast.show({ tone: 'success', title: giving ? words.recorded : words.withdrawn });
      onDone();
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict'
            ? words.changed
            : t.access.failed,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void save(event)} noValidate>
      {!giving && <p>{words.withdrawHelp}</p>}
      {minor && <p>{words.minor}</p>}
      {age === 'adult' && (
        <Checkbox
          label={words.byGuardian}
          checked={legalGuardian}
          onChange={(event) => setLegalGuardian(event.target.checked)}
        />
      )}
      {byGuardian && (
        <TextField
          label={words.guardianName}
          autoComplete="off"
          required
          maxLength={120}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
          }}
        />
      )}
      {minor && (
        <SelectField
          label={words.relation}
          placeholder={words.chooseRelation}
          required
          options={GUARDIAN_RELATIONS.map((value) => ({ value, label: words.relations[value] }))}
          value={relation}
          onChange={(event) => {
            setRelation(event.target.value);
            setError(undefined);
          }}
        />
      )}
      <SelectField
        label={words.language}
        options={Object.entries(PATIENT_LANGUAGES).map(([value, label]) => ({ value, label }))}
        value={language}
        onChange={(event) => setLanguage(event.target.value as PatientLanguage)}
      />
      {giving && (
        <section className="flex flex-col gap-1">
          <h3 className="font-medium">{words.wording}</h3>
          {language !== noticeLanguage && (
            <p className="text-warning">{words.noWording(PATIENT_LANGUAGES[language])}</p>
          )}
          <p lang={noticeLanguage} className="rounded-lg border border-border bg-raised p-3">
            {CONSENT_NOTICES[NOTICE_VERSION]?.[noticeLanguage][purpose]}
          </p>
        </section>
      )}
      <RadioGroup
        legend={words.method}
        value={method}
        onChange={setMethod}
        options={CONSENT_METHODS.map((value) => ({ value, label: words.methods[value] }))}
      />
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending}>
        {giving ? words.agree : words.confirmWithdraw}
      </Button>
    </form>
  );
}
