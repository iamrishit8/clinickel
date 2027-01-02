/** The addresses of the public pages. What they name stays after the `#`, out of server logs. */
export const bookingHref = (clinicId: string, branchId?: string) =>
  `#/book/${clinicId}${branchId ? `/${branchId}` : ''}`;

export const visitHref = (clinicId: string, visitId: string) => `#/v/${clinicId}/${visitId}`;

export const certificateHref = (clinicId: string, code: string) => `#/c/${clinicId}/${code}`;

/** The whole address, for a code to be scanned. `site` is empty for this same server. */
export const publicAddress = (site: string, href: string) =>
  `${site || window.location.origin}/visit.html${href}`;

const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const BOOK = new RegExp(`^#/book/${ID}(?:/${ID})?$`);
const VISIT = new RegExp(`^#/v/${ID}/${ID}$`);
const CERTIFICATE = new RegExp(`^#/c/${ID}/([A-Za-z0-9_-]{22})$`);

export type VisitPage =
  | { page: 'book'; clinicId: string; branchId: string | undefined }
  | { page: 'visit'; clinicId: string; visitId: string }
  | { page: 'certificate'; clinicId: string; code: string }
  | { page: 'none' };

export function pageFromHash(hash: string): VisitPage {
  const book = BOOK.exec(hash);
  if (book) return { page: 'book', clinicId: book[1] ?? '', branchId: book[2] };
  const visit = VISIT.exec(hash);
  if (visit) return { page: 'visit', clinicId: visit[1] ?? '', visitId: visit[2] ?? '' };
  const certificate = CERTIFICATE.exec(hash);
  if (certificate) {
    return { page: 'certificate', clinicId: certificate[1] ?? '', code: certificate[2] ?? '' };
  }
  return { page: 'none' };
}
