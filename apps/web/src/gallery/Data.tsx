import {
  BarChart,
  Button,
  DataView,
  EmptyState,
  ErrorState,
  CurveChart,
  LineChart,
  LoadingState,
  QrCode,
  StatTile,
  Table,
  Timeline,
  ToneBadge,
  type DataState,
} from '@clinickel/ui';
import { useState } from 'react';
import { GallerySection } from './GallerySection.tsx';

const queue = [
  { token: 'A-014', name: 'Asha Verma', doctor: 'Dr. Rao', due: '₹450' },
  { token: 'A-015', name: 'रमेश कुमार', doctor: 'Dr. Khan', due: '₹0' },
  { token: 'A-016', name: 'Mohammed Irfan Siddiqui', doctor: 'Dr. Rao', due: '₹1,250' },
];

type Queue = typeof queue;

const states: Record<string, DataState<Queue>> = {
  'With records': { status: 'ready', data: queue },
  Loading: { status: 'loading' },
  Empty: { status: 'ready', data: [] },
  Failed: {
    status: 'error',
    title: 'The queue could not be loaded',
    description: 'Nothing was lost. Check that the clinic hub is on.',
  },
  'Saved copy': { status: 'ready', data: queue, savedCopy: 'Offline. Saved copy from 10:42.' },
};

export function Data() {
  const [state, setState] = useState('With records');

  return (
    <GallerySection id="data" title="Data">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label="Patients today"
          value="42"
          change={{ text: 'Up 6 from yesterday', direction: 'up' }}
        />
        <StatTile
          label="Dues"
          value="₹12,450"
          change={{ text: 'Up ₹900 this week', direction: 'up', concern: true }}
        />
        <StatTile label="Average wait" value={null} note="No visits finished yet." />
      </div>

      <div className="flex flex-wrap gap-2">
        {Object.keys(states).map((name) => (
          <Button
            key={name}
            aria-pressed={state === name}
            onClick={() => setState(name)}
            variant={state === name ? 'secondary' : 'quiet'}
          >
            {name}
          </Button>
        ))}
      </div>
      <DataView
        state={states[state] ?? { status: 'loading' }}
        isEmpty={(rows) => rows.length === 0}
        empty={{ title: 'No patients waiting', description: 'New tokens appear here.' }}
        onRetry={() => setState('With records')}
      >
        {(rows) => (
          <Table
            caption="Token queue"
            rows={rows}
            rowKey={(row) => row.token}
            columns={[
              {
                key: 'token',
                header: 'Token',
                cell: (row) => <span className="font-mono whitespace-nowrap">{row.token}</span>,
              },
              { key: 'name', header: 'Patient', cell: (row) => row.name },
              {
                key: 'doctor',
                header: 'Doctor',
                cell: (row) => <span className="whitespace-nowrap">{row.doctor}</span>,
              },
              { key: 'due', header: 'Due', align: 'end', cell: (row) => row.due },
            ]}
          />
        )}
      </DataView>

      <div className="grid gap-3 lg:grid-cols-2">
        <BarChart
          title="Visits by hour"
          labelHeading="Hour"
          labels={['9 am', '10', '11', '12', '1 pm', '2', '3', '4', '5', '6', '7', '8 pm']}
          series={{ name: 'Visits', values: [4, 9, 12, 8, 3, 0, 2, 5, 7, 11, 9, 4] }}
        />
        {/* An invented child against invented curves, to show the form. */}
        <CurveChart
          title="Weight for age (kg)"
          xs={[0, 6, 12, 18, 24]}
          curves={[
            { name: '97th', values: [4.4, 10, 12, 13.7, 15] },
            { name: '50th', values: [3.3, 7.9, 9.6, 10.9, 12.2] },
            { name: '3rd', values: [2.5, 6.4, 7.8, 8.9, 9.9] },
          ]}
          points={[
            { x: 2, y: 5.2, label: '2 months' },
            { x: 9, y: 8.4, label: '9 months' },
            { x: 20, y: 10.6, label: '20 months' },
          ]}
          xFormat={String}
          xTitle="Age in months"
          headings={{ when: 'Age', value: 'Weight', note: 'Percentile' }}
        />
        <LineChart
          title="Blood pressure (mmHg)"
          labelHeading="Visit"
          labels={['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']}
          series={[
            { name: 'Systolic', values: [152, 148, null, 139, 136, 132] },
            { name: 'Diastolic', values: [96, 94, null, 90, 86, 84] },
          ]}
          reference={{ value: 140, label: 'Target under' }}
        />
      </div>

      <div className="rounded-lg border border-border bg-surface p-4">
        <Timeline
          label="Patient history"
          items={[
            {
              id: '3',
              dateTime: '2026-12-20',
              time: '20 Dec 2026',
              title: 'HbA1c report received',
              status: { tone: 'warning', label: 'Above target' },
              detail: '7.8%',
            },
            {
              id: '2',
              dateTime: '2026-11-14',
              time: '14 Nov 2026',
              title: 'Visit with Dr. Rao',
              detail: 'Fever and cough for three days.',
            },
            { id: '1', dateTime: '2026-10-02', time: '2 Oct 2026', title: 'Registered' },
          ]}
        />
      </div>
      <QrCode value="https://example.invalid/clinickel" label="Sample QR code" />
    </GallerySection>
  );
}

/** Each state on its own, for screens with nothing to load and for looking at them together. */
export function States() {
  return (
    <GallerySection id="states" title="States">
      <div className="grid gap-3 sm:grid-cols-3">
        <LoadingState />
        <EmptyState title="No bills today" description="Bills appear as they are made." />
        <ErrorState title="Reports could not be loaded" description="Check the clinic hub." />
      </div>
      <p className="flex flex-wrap gap-3">
        <ToneBadge tone="danger" />
        <ToneBadge tone="warning" />
        <ToneBadge tone="info" />
      </p>
    </GallerySection>
  );
}
