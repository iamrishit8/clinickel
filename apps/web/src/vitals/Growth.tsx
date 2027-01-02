/** A child's readings on the WHO growth references. */
import type { PatientSummary, VitalReading } from '@clinickel/contracts';
import {
  ageInDays,
  childFor,
  DAYS_A_MONTH,
  GROWTH_MEASURES,
  growthChart,
  standingOf,
  todayInIndia,
  type Child,
  type GrowthMeasure,
  type Standing,
} from '@clinickel/core';
import { formatNumber, type Locale, type Messages } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { CurveChart, RadioGroup } from '@clinickel/ui';
import { useState } from 'react';
import { seriesValues } from './describe.ts';

function standingText(locale: Locale, t: Messages, standing: Standing) {
  const words = t.vitals.growth;
  if ('beyond' in standing) return standing.beyond === 'above' ? words.farAbove : words.farBelow;
  if (standing.centile < 1) return words.under;
  if (standing.centile > 99) return words.over;
  return words.percentile(formatNumber(locale, Math.round(standing.centile)));
}

function Charts({ child, readings }: { child: Child; readings: readonly VitalReading[] }) {
  const { locale, t } = useI18n();
  const words = t.vitals.growth;
  const [measure, setMeasure] = useState<GrowthMeasure>('weight');
  const dated = readings
    .flatMap((one) => {
      const [value] = seriesValues(measure, one.values);
      const date = todayInIndia(new Date(one.takenAt));
      return value === undefined ? [] : [{ value, date, day: ageInDays(child.dateOfBirth, date) }];
    })
    .reverse();
  const latest = dated.at(-1);
  // Drawn over the ages that show the child now.
  const chart = growthChart(
    measure,
    child.sex,
    latest?.day ?? ageInDays(child.dateOfBirth, todayInIndia(new Date())),
  );
  const years = (chart?.months.at(-1) ?? 0) > 60;
  const unit = years ? 12 : 1;
  const place = (one: (typeof dated)[number]) => {
    const standing = standingOf(measure, child, one.date, one.value);
    return standing ? standingText(locale, t, standing) : undefined;
  };
  const latestPlace = latest && place(latest);
  return (
    <>
      <RadioGroup
        legend={words.choose}
        options={GROWTH_MEASURES.map((value) => ({ value, label: t.vitals.names[value] }))}
        value={measure}
        onChange={setMeasure}
      />
      {latestPlace && <p className="font-medium">{words.latest(latestPlace)}</p>}
      {!latest && <p className="text-muted">{words.noReadings}</p>}
      {chart && (
        <CurveChart
          key={measure}
          title={words.titles[measure]}
          xs={chart.months.map((month) => month / unit)}
          curves={chart.lines.map((line) => ({
            name: `P${String(line.centile)}`,
            values: line.values,
          }))}
          points={dated.map((one) => {
            const months = one.day / DAYS_A_MONTH;
            return {
              x: months / unit,
              y: one.value,
              label: words.ageMonths(formatNumber(locale, Math.floor(months))),
              note: place(one),
            };
          })}
          xFormat={(value) => formatNumber(locale, value)}
          xTitle={years ? words.years : words.months}
          headings={{ when: words.age, value: words.value, note: words.place }}
        />
      )}
      <p className="text-muted">{words.source}</p>
    </>
  );
}

/** Nothing is shown for an adult. */
export function Growth({
  patient,
  readings,
}: {
  patient: PatientSummary;
  readings: readonly VitalReading[];
}) {
  const words = useI18n().t.vitals.growth;
  const child = childFor(patient, todayInIndia(new Date()));
  if (child === 'adult') return null;
  // Without a date of birth or an age, nobody can tell that this is a child.
  if (child === 'birth_date' && !patient.dateOfBirth) return null;
  return (
    <section aria-label={words.title} className="flex flex-col gap-2">
      <h3 className="font-medium">{words.title}</h3>
      {typeof child === 'string' ? (
        <p className="text-muted">{child === 'sex' ? words.noSex : words.noBirthDate}</p>
      ) : (
        <Charts child={child} readings={readings} />
      )}
    </section>
  );
}
