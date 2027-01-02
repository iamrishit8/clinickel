import type { VitalReading } from '@clinickel/contracts';
import { formatDate } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { LineChart, RadioGroup } from '@clinickel/ui';
import { useState } from 'react';
import { todayInIndia } from '@clinickel/core';
import { seriesValues, unitOf, VITAL_SERIES, type VitalSeries } from './describe.ts';

/** As many readings as stay readable across a phone. */
const SHOWN = 12;

/** One measure over the visits it was taken at. `readings` are latest first. */
export function Trend({ readings }: { readings: readonly VitalReading[] }) {
  const { locale, t } = useI18n();
  const words = t.vitals;
  const measured = VITAL_SERIES.filter((series) =>
    readings.some((one) => seriesValues(series, one.values).length > 0),
  );
  const [chosen, setChosen] = useState<VitalSeries>();
  const series = chosen && measured.includes(chosen) ? chosen : measured[0];
  if (!series) return null;
  const taken = readings
    .filter((one) => seriesValues(series, one.values).length > 0)
    .slice(0, SHOWN)
    .reverse();
  const line = (index: number, name: string) => ({
    name,
    values: taken.map((one) => seriesValues(series, one.values)[index] ?? null),
  });
  return (
    <div className="flex flex-col gap-2">
      <RadioGroup
        legend={words.trend}
        options={measured.map((value) => ({ value, label: words.names[value] }))}
        value={series}
        onChange={setChosen}
      />
      <LineChart
        title={`${words.names[series]} (${unitOf(t, series)})`}
        labelHeading={words.when}
        labels={taken.map((one) => formatDate(locale, todayInIndia(new Date(one.takenAt))))}
        series={
          series === 'pressure'
            ? [line(0, words.fields.systolic), line(1, words.fields.diastolic)]
            : [line(0, words.names[series])]
        }
      />
    </div>
  );
}
