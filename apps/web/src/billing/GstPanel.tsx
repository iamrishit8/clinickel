/**
 * The GST figures of a period, and the files for the accountant and Tally. Both are made by the
 * server from what it holds, so without it there is nothing to show or to take.
 */
import { BOOK_FILES, type BookFile, type BookFileKind, type GstReport } from '@clinickel/contracts';
import { todayInIndia } from '@clinickel/core';
import { formatDate, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, SelectField, Table, TextField, type Column } from '@clinickel/ui';
import { useMemo, useState } from 'react';
import { post } from '../auth/api.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { useRefreshOnReturn } from './useRefreshOnReturn.ts';

/** The month before this one: the one whose return is due. */
function lastMonth(today: string) {
  const end = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  end.setUTCDate(0);
  const to = end.toISOString().slice(0, 10);
  return { from: `${to.slice(0, 7)}-01`, to };
}

function save({ filename, mediaType, content }: BookFile) {
  // The mark tells a spreadsheet that names in other scripts are UTF-8.
  const marked = mediaType === 'text/csv' ? `\uFEFF${content}` : content;
  const url = URL.createObjectURL(new Blob([marked], { type: `${mediaType};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

interface Line {
  key: string;
  name: string;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
}

export function GstPanel({ active }: { active: boolean }) {
  const { locale, t } = useI18n();
  const words = t.gst;
  const [period, setPeriod] = useState(() => lastMonth(todayInIndia(new Date())));
  const [gstin, setGstin] = useState<string>();
  const [failed, setFailed] = useState(false);
  const wrongOrder = !period.from || !period.to || period.from > period.to;

  const question = useMemo(
    () => (wrongOrder ? undefined : { ...period, ...(gstin && { gstin }) }),
    [wrongOrder, period, gstin],
  );
  const { answer, problem, refresh } = useAnswer<GstReport>(
    '/api/billing/gst',
    active ? question : undefined,
  );
  useRefreshOnReturn(active, refresh);

  const money = (paise: number) => formatMoney(locale, paise);
  const day = (date: string) => formatDate(locale, date);

  async function take(file: BookFileKind) {
    setFailed(false);
    try {
      save(await post<BookFile>('/api/billing/books/file', { ...question, file }));
    } catch {
      setFailed(true);
    }
  }

  const amounts = <Row extends Omit<Line, 'key' | 'name'>>(): Column<Row>[] =>
    (['taxablePaise', 'cgstPaise', 'sgstPaise'] as const).map((key) => ({
      key,
      header: words.columns[key],
      align: 'end',
      cell: (row) => money(row[key]),
    }));

  const rates: Line[] = answer
    ? [
        ...answer.rates.map((row) => ({
          ...row,
          key: String(row.gstRate),
          name: words.atRate(row.gstRate),
        })),
        ...(
          [
            ['nil', words.nil, answer.nilPaise],
            ['exempt', words.exempt, answer.exemptPaise],
          ] as const
        ).map(([key, name, taxablePaise]) => ({
          key,
          name,
          taxablePaise,
          cgstPaise: 0,
          sgstPaise: 0,
        })),
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">{words.help}</p>
      <div className="flex flex-wrap gap-3">
        {(['from', 'to'] as const).map((end) => (
          <TextField
            key={end}
            label={words[end]}
            type="date"
            value={period[end]}
            onChange={(event) => setPeriod((now) => ({ ...now, [end]: event.target.value }))}
          />
        ))}
        {answer && answer.registrations.length > 1 && (
          <SelectField
            label={words.gstin}
            value={answer.gstin ?? ''}
            options={answer.registrations.map((one) => ({
              value: one.gstin,
              label: `${one.gstin} · ${one.branches.join(', ')}`,
            }))}
            onChange={(event) => setGstin(event.target.value)}
          />
        )}
      </div>
      {wrongOrder && <p className="text-warning">{words.wrongOrder}</p>}
      {!wrongOrder && (!answer || problem) && (
        <p className={problem ? 'text-warning' : 'text-muted'}>
          {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
        </p>
      )}
      {answer && (
        <>
          {answer.gstin ? (
            <>
              <h2 className="text-heading">{words.forGstin(answer.gstin)}</h2>
              {answer.partial && <p className="text-warning">{words.partial}</p>}
              <Table
                caption={words.supplies(day(answer.from), day(answer.to))}
                columns={[
                  { key: 'name', header: words.columns.rate, cell: (row: Line) => row.name },
                  ...amounts<Line>(),
                ]}
                rows={rates}
                rowKey={(row) => row.key}
              />
              {answer.codes.length > 0 && (
                <Table
                  caption={words.byCode}
                  columns={[
                    {
                      key: 'code',
                      header: words.columns.code,
                      cell: (row) =>
                        `${row.taxCode ?? words.noCode} · ${
                          row.gstRate === null ? words.exempt : words.atRate(row.gstRate)
                        }`,
                    },
                    {
                      key: 'quantity',
                      header: words.columns.quantity,
                      align: 'end',
                      cell: (row) => row.quantity,
                    },
                    {
                      key: 'total',
                      header: words.columns.total,
                      align: 'end',
                      cell: (row) => money(row.totalPaise),
                    },
                    ...amounts<GstReport['codes'][number]>(),
                  ]}
                  rows={answer.codes}
                  rowKey={(row) => `${row.taxCode ?? ''}:${String(row.gstRate)}`}
                />
              )}
              {answer.documents.length > 0 && (
                <Table
                  caption={words.documents}
                  columns={[
                    {
                      key: 'kind',
                      header: words.columns.document,
                      cell: (row) => words.kinds[row.kind],
                    },
                    { key: 'from', header: words.columns.first, cell: (row) => row.from },
                    { key: 'to', header: words.columns.last, cell: (row) => row.to },
                    {
                      key: 'count',
                      header: words.columns.count,
                      align: 'end',
                      cell: (row) => row.count,
                    },
                  ]}
                  rows={answer.documents}
                  rowKey={(row) => row.from}
                />
              )}
              <section aria-label={words.inputTax} className="flex flex-col gap-2">
                <h3 className="text-heading">{words.inputTax}</h3>
                <p className="text-muted">{words.inputTaxHelp}</p>
                {answer.inputTax.length === 0 ? (
                  <p className="text-muted">{words.noInputTax}</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {answer.inputTax.map((row) => (
                      <li
                        key={`${row.vendorGstin} ${row.billDate} ${row.billNumber ?? ''} ${String(row.amountPaise)}`}
                        className="ck-user-text"
                      >
                        {[
                          day(row.billDate),
                          row.vendorName,
                          row.vendorGstin,
                          row.billNumber,
                          words.taxOf(money(row.gstPaise), money(row.amountPaise)),
                          row.interState && words.igst,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </li>
                    ))}
                  </ul>
                )}
                {answer.taxWithoutGstinPaise > 0 && (
                  <p className="text-warning">
                    {words.withoutGstin(money(answer.taxWithoutGstinPaise))}
                  </p>
                )}
              </section>
            </>
          ) : (
            <p>{words.notRegistered}</p>
          )}
          {answer.unregisteredPaise !== 0 && (
            <p className="text-warning">{words.unregistered(money(answer.unregisteredPaise))}</p>
          )}
          <section aria-label={words.files} className="flex flex-col gap-2">
            <h2 className="text-heading">{words.files}</h2>
            <p className="text-muted">{words.tallyHelp}</p>
            <div className="flex flex-wrap gap-2">
              {BOOK_FILES.filter((file) => answer.gstin !== null || file.startsWith('tally')).map(
                (file) => (
                  <Button key={file} onClick={() => void take(file)}>
                    {words.fileNames[file]}
                  </Button>
                ),
              )}
            </div>
            {failed && (
              <p role="alert" className="text-warning">
                {words.fileFailed}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
