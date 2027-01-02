/** What is typed into the form, and the certificate it would make. */
import {
  certificateContent,
  type CertificateContent,
  type CertificateKind,
} from '@clinickel/contracts';
import { certificateProblem, type CertificateProblem } from '@clinickel/core';

export const blankDraft = (today: string) => ({
  illness: '',
  restFrom: today,
  restTo: today,
  purpose: '',
  fitFrom: today,
  findings: '',
  to: '',
  urgent: false,
  reason: '',
  history: '',
  remarks: '',
});
export type Draft = ReturnType<typeof blankDraft>;

const fieldsOf = (kind: CertificateKind, draft: Draft) => {
  const { illness, restFrom, restTo, purpose, fitFrom, findings, to, urgent, reason, history } =
    draft;
  const { remarks } = draft;
  if (kind === 'medical') return { kind, illness, restFrom, restTo, remarks };
  if (kind === 'fitness') return { kind, purpose, fitFrom, findings, remarks };
  return { kind, to, urgent, reason, history, remarks };
};

/** The content to issue, or why there is none yet: a date problem, or a box still to fill. */
export function contentOf(
  kind: CertificateKind,
  draft: Draft,
  today: string,
): { content: CertificateContent } | { problem: CertificateProblem | 'fill' } {
  const parsed = certificateContent.safeParse(fieldsOf(kind, draft));
  if (!parsed.success) return { problem: 'fill' };
  const problem = certificateProblem(parsed.data, today);
  return problem ? { problem } : { content: parsed.data };
}
