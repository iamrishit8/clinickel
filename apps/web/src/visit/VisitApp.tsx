/** The public pages: a patient's own phone, signed in to nothing. */
import { isLocale, localeInfo, locales } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { SelectField } from '@clinickel/ui';
import { useHash } from '../shell/routes.ts';
import { BookingPage } from './BookingPage.tsx';
import { CertificatePage } from './CertificatePage.tsx';
import { pageFromHash } from './links.ts';
import { StatusPage } from './StatusPage.tsx';

export function VisitApp() {
  const { locale, setLocale, t } = useI18n();
  const page = pageFromHash(useHash());
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 p-4">
      <div className="self-end">
        <SelectField
          label={t.visit.language}
          value={locale}
          onChange={(event) => {
            if (isLocale(event.target.value)) setLocale(event.target.value);
          }}
          options={locales.map((one) => ({ value: one, label: localeInfo[one].name }))}
        />
      </div>
      {page.page === 'book' && (
        <BookingPage key={page.clinicId} clinicId={page.clinicId} branchId={page.branchId} />
      )}
      {page.page === 'visit' && (
        <StatusPage key={page.visitId} clinicId={page.clinicId} visitId={page.visitId} />
      )}
      {page.page === 'certificate' && (
        <CertificatePage key={page.code} clinicId={page.clinicId} code={page.code} />
      )}
      {page.page === 'none' && <p>{t.visit.noPage}</p>}
    </main>
  );
}
