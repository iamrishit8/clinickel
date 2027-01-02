/**
 * Invented conversations with families of the demo clinic, whose numbers reach nobody. Removed
 * before shipping, with the rest of the demo data.
 */
import type { PastMessage } from './simulator.ts';
import type { MediaFile, OutboundContent } from './whatsapp.ts';

export const DEMO_WHATSAPP_NAME = 'Sahyadri Family Clinic (Demo)';

/** As the demo seed numbers its households. */
export const DEMO_WHATSAPP_PHONES: readonly { phone: string; label: string }[] = [
  { phone: '+915550001000', label: 'Shinde family' },
  { phone: '+915550001001', label: 'Gupta family' },
  { phone: '+915550001002', label: 'Fernandes family' },
];

/** A one-page PDF saying only that it is invented. */
export function demoDocument(): MediaFile {
  const stream = 'BT /F1 16 Tf 40 780 Td (Clinickel demo document. Not a real record.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = pdf.length;
  const size = String(objects.length + 1);
  pdf += `xref\n0 ${size}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${String(start)}\n%%EOF\n`;
  return {
    name: 'demo-document.pdf',
    mediaType: 'application/pdf',
    data: new TextEncoder().encode(pdf),
  };
}

export type SampleKind = 'text' | 'buttons' | 'list' | 'document' | 'template';

/** One message of each kind, to try the on-screen phone with. The wording is not a product's. */
export function sampleMessage(kind: SampleKind): OutboundContent {
  switch (kind) {
    case 'text':
      return { type: 'text', text: 'Sample: the clinic opens at 9 in the morning.' };
    case 'buttons':
      return {
        type: 'buttons',
        text: 'Sample: will you come for your visit tomorrow?',
        buttons: [
          { id: 'yes', title: 'Yes' },
          { id: 'no', title: 'No' },
        ],
      };
    case 'list':
      return {
        type: 'list',
        text: 'Sample: choose a time.',
        action: 'See times',
        rows: [
          { id: '1000', title: '10:00 am', description: 'Dr. Arjun Deshpande' },
          { id: '1030', title: '10:30 am', description: 'Dr. Arjun Deshpande' },
          { id: '1800', title: '6:00 pm', description: 'Dr. Farida Shaikh' },
        ],
      };
    case 'document':
      return { type: 'document', file: demoDocument(), caption: 'Sample: a document.' };
    case 'template':
      return {
        type: 'template',
        name: 'sample_reminder',
        language: 'en',
        params: ['tomorrow'],
        preview: 'Sample: a reminder that your follow-up is tomorrow.',
        buttons: [{ id: 'stop', title: 'Stop reminders' }],
      };
  }
}

const DAY = 24 * 60;

export function demoWhatsAppHistory(): PastMessage[] {
  const [shinde, gupta, fernandes] = DEMO_WHATSAPP_PHONES.map(({ phone }) => phone) as [
    string,
    string,
    string,
  ];
  return [
    {
      phone: shinde,
      minutesAgo: 50,
      message: { from: 'patient', content: { type: 'text', text: 'Is Dr. Arjun in today?' } },
    },
    {
      phone: shinde,
      minutesAgo: 45,
      message: {
        from: 'clinic',
        content: { type: 'text', text: 'Yes, from 10 in the morning. Please come to the desk.' },
      },
    },
    // Older than a day: only a template may be sent here until the patient writes again.
    {
      phone: gupta,
      minutesAgo: 3 * DAY,
      message: { from: 'clinic', content: sampleMessage('template') },
    },
    {
      phone: fernandes,
      minutesAgo: 2 * DAY + 20,
      message: { from: 'patient', content: { type: 'text', text: 'Please send my last bill.' } },
    },
    {
      phone: fernandes,
      minutesAgo: 2 * DAY,
      message: { from: 'clinic', content: sampleMessage('document') },
    },
  ];
}
