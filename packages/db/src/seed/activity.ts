/**
 * Invented activity for the demo clinic: past visits once, and each day a queue and bookings.
 * Rows are written as the screens would have left them, except that signed prescriptions say
 * their safety check did not run, because here none does.
 */
import {
  momentInIndia,
  billDocument,
  billLines,
  billNumber,
  billSeries,
  creditNoteSeries,
  billTotals,
  financialYear,
  NOTE_SECTIONS,
  NOTICE_VERSION,
  priorityOnArrival,
  weekdayOf,
  type PrescriptionLine,
  type PrescriptionSheet,
  gstinCheckCharacter,
} from '@clinickel/core';
import { eq } from 'drizzle-orm';
import {
  addAdvanceUse,
  addBill,
  refundsOn,
  paymentsOn,
  cashOpeningsOn,
  cashCountsOn,
  addCashOpening,
  addCashCount,
  addDiscountDecision,
  addDiscountRequest,
  setDiscountLimitRow,
  lastCreditNoteSequence,
  addRefund,
  addPaymentCheck,
  addCreditNote,
  addPayments,
  billsFor,
  lastBillSequence,
  listServices,
  listTaxRegistrations,
  setUpiAccount,
} from '../billing.ts';
import {
  addExpense,
  addExpensePayment,
  addExpenseStrike,
  addVendor,
  expensePaymentsOn,
  listVendors,
} from '../expenses.ts';
import { addClaim, addClaimEvent, addClaimRelease, addPolicy } from '../insurance.ts';
import { insertConsentEvent } from '../consent.ts';
import { addCancellation, addCertificate } from '../certificates.ts';
import {
  insertClinicalEntry,
  insertInkEntry,
  insertPaperPage,
  insertPaperReading,
  insertPaperReview,
  insertReadingRequest,
  saveNoteSection,
} from '../clinical.ts';
import type { Database, TenantTx } from '../database.ts';
import { currentPatients } from '../patients.ts';
import { findClinic, findMembership, listBranches } from '../identity.ts';
import { addSignedPrescription, savePrescriptionRow, signedFor } from '../prescriptions.ts';
import { queueOn } from '../queue.ts';
import {
  appointments,
  holidays,
  medicines,
  patients,
  prescriptionTemplates,
  queueEntries,
} from '../schema/index.ts';
import { findLetterhead, listDoctorProfiles } from '../setup.ts';
import { insertVitalReading } from '../vitals.ts';
import {
  DEMO_CERTIFICATES,
  DEMO_FACTS,
  DEMO_GROWTH,
  DEMO_MEDICINES,
  DEMO_VISITS,
  type Who,
} from './activity-data.ts';
import { DEMO_CLINIC_ID } from './demo.ts';
import { DEMO_PAGE_DRAFT, DEMO_PAGE_IMAGE } from './demo-page.ts';
import { DEMO_HOUSEHOLDS, DEMO_STAFF } from './demo-data.ts';
import { runSeeds, type Seed, type SeedContext } from './framework.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;

const dayFrom = (now: Date, days: number) =>
  momentInIndia(new Date(now.getTime() + days * DAY)).date;

const patientOf = ({ id }: SeedContext, [household, member]: Who) =>
  id(`patient:${household}:${member}`);

const member = ([household, index]: Who) => {
  const found = DEMO_HOUSEHOLDS[household]?.members[index];
  if (!found) throw new Error(`No demo patient ${household}:${index}`);
  return found;
};

const lines = (
  { id }: SeedContext,
  key: string,
  items: readonly Omit<PrescriptionLine, 'id'>[],
): PrescriptionLine[] => items.map((item, n) => ({ id: id(`line:${key}:${n}`), ...item }));

/** The letterhead, doctor and patient copied onto a signed document. */
async function sheet(
  tx: TenantTx,
  context: SeedContext,
  doctor: number,
  who: Who,
): Promise<PrescriptionSheet> {
  const staffId = context.id(`staff:${doctor}`);
  const clinic = await findClinic(tx);
  const staff = await findMembership(tx, staffId);
  if (!clinic || !staff?.registrationNumber) throw new Error('The demo clinic is not seeded');
  const letterhead = await findLetterhead(tx);
  const profile = (await listDoctorProfiles(tx)).find((one) => one.staffId === staffId);
  const [fullName, sex, dateOfBirth] = member(who);
  return {
    clinic: {
      name: clinic.name,
      tagline: letterhead?.tagline ?? null,
      footer: letterhead?.footer ?? null,
    },
    branches: (await listBranches(tx)).map(({ name, address, city, state, pinCode, phone }) => ({
      name,
      address,
      city,
      state,
      pinCode,
      phone,
    })),
    doctor: {
      name: staff.fullName,
      registrationNumber: staff.registrationNumber,
      qualifications: profile?.qualifications ?? null,
    },
    patient: { name: fullName, sex, dateOfBirth, dateOfBirthEstimated: false },
  };
}

const noReadings = {
  weightKg: null,
  heightCm: null,
  headCm: null,
  temperatureF: null,
  pulse: null,
  systolic: null,
  diastolic: null,
  spo2: null,
  respiratory: null,
};

async function seedRecords(tx: TenantTx, context: SeedContext) {
  const { clinicId, id } = context;
  for (const [n, fact] of DEMO_FACTS.entries()) {
    await insertClinicalEntry(tx, {
      id: id(`fact:${n}`),
      clinicId,
      patientId: patientOf(context, fact.who),
      kind: fact.kind,
      name: fact.name,
      note: fact.note ?? null,
      recordedBy: id('staff:0'),
    });
  }
  // Care and messages agreed to by everyone with a history; a parent agrees for a child.
  const agreed: readonly [Who, { name: string; relation: 'mother' | 'father' } | null][] = [
    [[0, 0], null],
    [[0, 1], null],
    [[0, 3], { name: 'Anita Shinde', relation: 'mother' }],
    [[1, 0], null],
    [[1, 1], null],
    [[2, 0], null],
    [[3, 0], null],
    [[6, 0], null],
    [[11, 1], { name: 'Pooja Kale', relation: 'mother' }],
  ];
  for (const [who, guardian] of agreed) {
    for (const purpose of ['care', 'messages'] as const) {
      await insertConsentEvent(tx, {
        clinicId,
        patientId: patientOf(context, who),
        purpose,
        decision: 'given',
        language: 'en',
        noticeLanguage: 'en',
        noticeVersion: NOTICE_VERSION,
        method: 'verbal',
        guardianName: guardian?.name ?? null,
        guardianRelation: guardian?.relation ?? null,
        recordedBy: id('staff:3'),
      });
    }
  }
}

async function seedVisits(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const branchId = id('branch:1');
  const tokens = new Map<string, number>();
  for (const [n, visit] of DEMO_VISITS.entries()) {
    const patientId = patientOf(context, visit.who);
    const membershipId = id(`staff:${visit.doctor}`);
    const date = dayFrom(now, -visit.daysAgo);
    const at = (minutes: number) =>
      new Date(Date.parse(`${date}T10:00:00+05:30`) + minutes * MINUTE);
    const place = `${date}:${visit.doctor}`;
    const number = (tokens.get(place) ?? 0) + 1;
    tokens.set(place, number);
    const appointmentId = id(`visit-booking:${n}`);
    await tx.insert(appointments).values({
      id: appointmentId,
      clinicId,
      patientId,
      branchId,
      membershipId,
      date,
      time: '10:00',
      status: 'attended',
      channel: 'phone',
    });
    await tx.insert(queueEntries).values({
      id: id(`visit-token:${n}`),
      clinicId,
      patientId,
      branchId,
      membershipId,
      date,
      number,
      status: 'done',
      appointmentId,
      checkedInAt: at(0),
      consultingAt: at(8),
      doneAt: at(17),
    });
    for (const section of NOTE_SECTIONS) {
      await saveNoteSection(tx, {
        clinicId,
        patientId,
        membershipId,
        date,
        section,
        text: visit[section],
      });
    }
    const items = lines(context, `visit:${n}`, visit.items);
    const written = { clinicId, patientId, membershipId, date, items, advice: visit.advice };
    await savePrescriptionRow(tx, { ...written, overrides: null });
    await addSignedPrescription(tx, {
      ...written,
      version: 1,
      signedAt: at(16),
      overrides: null,
      safety: { source: null, warnings: [], notChecked: [{ what: 'database_missing' }] },
      sheet: await sheet(tx, context, visit.doctor, visit.who),
    });
    if (visit.readings) {
      const [systolic, diastolic, weightKg] = visit.readings;
      await insertVitalReading(tx, {
        ...noReadings,
        clinicId,
        patientId,
        takenAt: at(5),
        systolic,
        diastolic,
        weightKg,
        pulse: 78,
        spo2: 98,
        recordedBy: membershipId,
      });
    }
  }
  // One who did not come and one who called off.
  for (const [n, status] of (['no_show', 'cancelled'] as const).entries()) {
    await tx.insert(appointments).values({
      id: id(`missed:${n}`),
      clinicId,
      patientId: patientOf(context, [8, n]),
      branchId,
      membershipId: id('staff:1'),
      date: dayFrom(now, -3),
      time: `11:${n}0`,
      status,
      channel: 'phone',
      cancelReason: status === 'cancelled' ? 'patient' : null,
    });
  }
}

async function seedGrowth(tx: TenantTx, context: SeedContext, now: Date) {
  for (const { who, readings } of DEMO_GROWTH) {
    const born = member(who)[2];
    if (!born) continue;
    for (const [months, weightKg, heightCm, headCm] of readings) {
      const takenAt = new Date(Date.parse(`${born}T11:00:00+05:30`) + months * 30.44 * DAY);
      if (takenAt > now) continue;
      await insertVitalReading(tx, {
        ...noReadings,
        clinicId: context.clinicId,
        patientId: patientOf(context, who),
        takenAt,
        weightKg,
        heightCm,
        headCm,
        recordedBy: context.id('staff:0'),
      });
    }
  }
}

async function seedDocuments(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const certificates = DEMO_CERTIFICATES((days) => dayFrom(now, days));
  for (const [n, certificate] of certificates.entries()) {
    const issuedAt = new Date(now.getTime() - certificate.daysAgo * DAY);
    const certificateId = await addCertificate(tx, {
      clinicId,
      patientId: patientOf(context, certificate.who),
      membershipId: id(`staff:${certificate.doctor}`),
      date: dayFrom(now, -certificate.daysAgo),
      issuedAt,
      // The same shape as a real code, and as hard to guess as this public file allows.
      code: id(`certificate-code:${n}`).replaceAll('-', '').slice(-22),
      content: certificate.content,
      sheet: await sheet(tx, context, certificate.doctor, certificate.who),
    });
    if (certificate.cancelled) {
      await addCancellation(tx, {
        clinicId,
        certificateId,
        membershipId: id(`staff:${certificate.doctor}`),
        cancelledAt: new Date(issuedAt.getTime() + 60 * MINUTE),
        reason: certificate.cancelled,
      });
    }
  }
}

async function seedDoctorsOwn(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const { FEVER, COLD, DIABETES, PRESSURE } = DEMO_MEDICINES;
  for (const doctor of [0, 1, 2]) {
    for (const [n, [name, items, advice]] of (
      [
        ['Common cold', [FEVER, COLD], 'Warm fluids and rest.'],
        ['Sugar and pressure', [DIABETES, PRESSURE], 'Walk 30 minutes a day.'],
      ] as const
    ).entries()) {
      await tx.insert(prescriptionTemplates).values({
        clinicId,
        membershipId: id(`staff:${doctor}`),
        name,
        items: lines(context, `template:${doctor}:${n}`, items),
        advice,
      });
    }
  }
  await tx.insert(medicines).values({
    clinicId,
    brand: 'Sahyadri ORS (Demo)',
    salts: [{ name: 'Oral rehydration salts', strength: '21 g' }],
    form: 'powder',
    addedBy: id('staff:0'),
  });
  await tx.insert(holidays).values({
    clinicId,
    branchId: null,
    membershipId: id('staff:2'),
    fromDate: dayFrom(now, 20),
    toDate: dayFrom(now, 22),
    reason: 'At a conference',
  });
  // A few strokes of "handwriting": a ringed cross marking where it hurts.
  const stroke = (n: number, xy: readonly (readonly [number, number])[]) => ({
    id: id(`stroke:${n}`),
    points: xy.flatMap(([x, y]) => [x, y, 5]),
  });
  const ring = Array.from({ length: 25 }, (_, n) => {
    const angle = (n / 24) * 2 * Math.PI;
    return [
      500 + Math.round(120 * Math.cos(angle)),
      400 + Math.round(120 * Math.sin(angle)),
    ] as const;
  });
  await insertInkEntry(tx, {
    clinicId,
    patientId: patientOf(context, [1, 0]),
    membershipId: id('staff:0'),
    date: dayFrom(now, -7),
    added: [
      stroke(0, ring),
      stroke(1, [
        [450, 350],
        [550, 450],
      ]),
      stroke(2, [
        [550, 350],
        [450, 450],
      ]),
    ],
    erased: [],
  });
}

/** A handwritten page, photographed and waiting to be read. */
async function seedPaper(tx: TenantTx, context: SeedContext, now: Date) {
  await insertPaperPage(tx, {
    id: context.id('paper:0'),
    clinicId: context.clinicId,
    patientId: patientOf(context, [1, 0]),
    membershipId: context.id('staff:0'),
    date: dayFrom(now, 0),
    image: DEMO_PAGE_IMAGE,
    width: 600,
    height: 800,
    edges: 'found',
    sharpness: 'sharp',
    glare: 'none',
  });
}

/** The same page on another record, already read, so that checking it can be tried at once. */
async function seedReadPaper(tx: TenantTx, context: SeedContext, now: Date) {
  const common = { clinicId: context.clinicId };
  await insertPaperPage(tx, {
    ...common,
    id: context.id('paper:1'),
    patientId: patientOf(context, [0, 1]),
    membershipId: context.id('staff:0'),
    date: dayFrom(now, 0),
    image: DEMO_PAGE_IMAGE,
    width: 600,
    height: 800,
    edges: 'found',
    sharpness: 'sharp',
    glare: 'none',
  });
  await insertReadingRequest(tx, {
    ...common,
    id: context.id('paper-request:1'),
    pageId: context.id('paper:1'),
    membershipId: context.id('staff:0'),
  });
  await insertPaperReading(tx, {
    ...common,
    requestId: context.id('paper-request:1'),
    model: 'demonstration',
    demonstration: true,
    draft: DEMO_PAGE_DRAFT,
  });
}

/**
 * A page checked last week, on which the doctor wrote an abbreviation out. The page read above
 * has the same one, so that what has been learnt from this shows there.
 */
async function seedCheckedPaper(tx: TenantTx, context: SeedContext, now: Date) {
  const common = { clinicId: context.clinicId };
  const patientId = patientOf(context, [0, 0]);
  const membershipId = context.id('staff:0');
  const date = dayFrom(now, -7);
  const pageId = context.id('paper:2');
  const requestId = context.id('paper-request:2');
  const written = 'Upper respiratory tract infection';
  await insertPaperPage(tx, {
    ...common,
    id: pageId,
    patientId,
    membershipId,
    date,
    image: DEMO_PAGE_IMAGE,
    width: 600,
    height: 800,
    edges: 'found',
    sharpness: 'sharp',
    glare: 'none',
  });
  await insertReadingRequest(tx, { ...common, id: requestId, pageId, membershipId });
  const [diagnosis] = DEMO_PAGE_DRAFT.diagnosis;
  if (!diagnosis) throw new Error('The demo page has no diagnosis');
  await insertPaperReading(tx, {
    ...common,
    requestId,
    model: 'demonstration',
    demonstration: true,
    draft: {
      date: null,
      complaints: [],
      examination: [],
      diagnosis: [diagnosis],
      plan: [],
      vitals: [],
      medicines: [],
      followUp: null,
      missed: false,
    },
  });
  await saveNoteSection(tx, {
    ...common,
    patientId,
    membershipId,
    date,
    section: 'diagnosis',
    text: written,
  });
  await insertPaperReview(tx, {
    ...common,
    pageId,
    membershipId,
    date,
    outcome: 'used',
    review: {
      note: { complaints: [], examination: [], diagnosis: [written], plan: [] },
      followUp: null,
      medicines: [],
      confirmed: [],
    },
  });
}

/** Today's tokens: who, how far they have got, and how long ago they arrived. */
const TODAY: readonly {
  who: Who;
  doctor: number;
  status: 'waiting' | 'vitals' | 'ready' | 'consulting' | 'done';
  minutesAgo: number;
  emergency?: string;
}[] = [
  { who: [0, 0], doctor: 0, status: 'done', minutesAgo: 70 },
  { who: [0, 1], doctor: 0, status: 'consulting', minutesAgo: 55 },
  { who: [1, 0], doctor: 0, status: 'ready', minutesAgo: 40 },
  { who: [3, 0], doctor: 0, status: 'waiting', minutesAgo: 25 },
  { who: [0, 3], doctor: 0, status: 'waiting', minutesAgo: 5, emergency: 'High fever in a baby' },
  { who: [2, 0], doctor: 1, status: 'done', minutesAgo: 60 },
  { who: [6, 0], doctor: 1, status: 'consulting', minutesAgo: 35 },
  { who: [4, 0], doctor: 1, status: 'vitals', minutesAgo: 20 },
  { who: [5, 0], doctor: 1, status: 'waiting', minutesAgo: 10 },
  { who: [9, 0], doctor: 2, status: 'waiting', minutesAgo: 15 },
  { who: [10, 0], doctor: 2, status: 'waiting', minutesAgo: 8 },
];

async function seedQueue(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const branchId = id('branch:1');
  const date = dayFrom(now, 0);
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  const born = new Map(
    (
      await tx
        .select({ id: patients.id, dateOfBirth: patients.dateOfBirth })
        .from(patients)
        .where(eq(patients.clinicId, clinicId))
    ).map((row) => [row.id, row.dateOfBirth]),
  );
  // A doctor whose tokens have already started today is left alone.
  const busy = new Set((await queueOn(tx, branchId, date)).map((row) => row.membershipId));
  const numbers = new Map<number, number>();
  for (const [n, token] of TODAY.entries()) {
    const membershipId = id(`staff:${token.doctor}`);
    if (busy.has(membershipId)) continue;
    const number = (numbers.get(token.doctor) ?? 0) + 1;
    numbers.set(token.doctor, number);
    const patientId = patientOf(context, token.who);
    const reached = (...states: string[]) => states.includes(token.status);
    await tx.insert(queueEntries).values({
      id: id(`token:${date}:${n}`),
      clinicId,
      patientId,
      branchId,
      membershipId,
      date,
      number,
      status: token.status,
      priority: token.emergency
        ? 'emergency'
        : priorityOnArrival(born.get(patientId) ?? null, date),
      priorityReason: token.emergency ?? null,
      checkedInAt: ago(token.minutesAgo),
      vitalsAt: reached('vitals', 'ready') ? ago(token.minutesAgo - 5) : null,
      consultingAt: reached('consulting', 'done') ? ago(Math.min(token.minutesAgo, 20)) : null,
      doneAt: reached('done') ? ago(10) : null,
    });
    if (token.status === 'ready') {
      await insertVitalReading(tx, {
        ...noReadings,
        clinicId,
        patientId,
        takenAt: ago(token.minutesAgo - 5),
        systolic: 132,
        diastolic: 84,
        pulse: 80,
        temperatureF: 98.4,
        spo2: 98,
        weightKg: 74,
        recordedBy: id('staff:3'),
      });
    }
  }
}

/** Patients booked ahead, none of whom are in today's queue. */
const BOOKED: readonly Who[] = [
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [4, 2],
  [7, 0],
  [8, 0],
  [8, 1],
  [11, 0],
  [6, 1],
  [0, 2],
  [3, 2],
];
const TIMES = ['17:30', '17:50', '18:10', '18:30'];
const DAYS_AHEAD = 7;

/**
 * Each day of the coming week is booked once, whichever day's seeding gets there first: its rows
 * are named by the date booked, so a later run leaves them, and anything done to them, alone.
 */
async function seedBookings(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  for (let ahead = 0; ahead < DAYS_AHEAD; ahead++) {
    const date = dayFrom(now, ahead);
    // The demo clinic is shut on Sundays.
    if (weekdayOf(date) === 7) continue;
    const turn = Math.floor(Date.parse(date) / DAY);
    await tx
      .insert(appointments)
      .values(
        TIMES.map((time, n) => {
          const who = BOOKED[(turn * TIMES.length + n) % BOOKED.length] as Who;
          return {
            id: id(`booking:${date}:${n}`),
            clinicId,
            patientId: patientOf(context, who),
            branchId: id('branch:1'),
            // The third doctor is away for some days, so the first two take the bookings.
            membershipId: id(`staff:${n % 2}`),
            date,
            time,
            channel: n === 3 ? ('online' as const) : ('phone' as const),
          };
        }),
      )
      .onConflictDoNothing();
  }
}

/** One bill raised at the desk for listed items; nothing if the list no longer has them. */
async function demoBill(
  tx: TenantTx,
  context: SeedContext,
  who: Who,
  names: string[],
  issuedAt: Date,
  discount?: { paise: number; reason: string },
) {
  const { clinicId, id } = context;
  const clinic = await findClinic(tx);
  const [branch] = await listBranches(tx);
  if (!clinic || !branch) throw new Error('The demo clinic is not seeded');
  const gstin =
    (await listTaxRegistrations(tx)).find((one) => one.branchId === branch.id)?.gstin ?? null;
  const charges = (await listServices(tx))
    .filter((item) => names.includes(item.name))
    .map((item) => ({
      description: item.name,
      taxCode: item.taxCode,
      quantity: 1,
      unitPricePaise: item.pricePaise,
      gstRate: item.gstRate,
    }));
  const lines = billLines(charges, gstin !== null, discount?.paise);
  // A clinic whose price list was changed by hand is left alone.
  if (lines.length === 0) return undefined;
  const date = dayFrom(issuedAt, 0);
  const series = billSeries(branch.id, 'H');
  const year = financialYear(date);
  const sequence = (await lastBillSequence(tx, series, year)) + 1;
  const { name, address, city, state, pinCode, phone } = branch;
  const totals = billTotals(lines);
  const billId = await addBill(tx, {
    clinicId,
    patientId: patientOf(context, who),
    branchId: branch.id,
    // The receptionist.
    membershipId: id(`staff:${DEMO_STAFF.findIndex(([, role]) => role === 'receptionist')}`),
    series,
    financialYear: year,
    sequence,
    number: billNumber(series, year, sequence),
    date,
    issuedAt,
    document: billDocument(lines, gstin !== null),
    lines,
    sheet: {
      clinicName: clinic.name,
      branch: { name, address, city, state, pinCode, phone },
      gstin,
      patientName: member(who)[0],
    },
    discountPaise: discount?.paise ?? 0,
    discountReason: discount?.reason ?? null,
    ...totals,
  });
  return { billId, branchId: branch.id, ...totals };
}

/** Bills at the counter: today's, so the day's list is never empty, and from the items sold. */
async function seedBills(tx: TenantTx, context: SeedContext, now: Date) {
  const bills: { who: Who; names: string[] }[] = [
    { who: [0, 0], names: ['Dressing', 'Injection charge'] },
    { who: [1, 0], names: ['ECG', 'Random blood sugar (finger prick)'] },
    { who: [2, 0], names: ['Nebulisation', 'Copy of records'] },
    // Taxed and untaxed items together, long enough to try both printed layouts.
    { who: [3, 0], names: ['Dressing', 'Cosmetic skin peel', 'Copy of records', 'ECG'] },
  ];
  for (const [n, { who, names }] of bills.entries()) {
    // Never later than now, and in the order numbered.
    const issuedAt = new Date(now.getTime() - (bills.length - n) * MINUTE);
    await demoBill(tx, context, who, names, issuedAt);
  }
}

/**
 * Discounts: reception's limit, a bill within it, and two requests for the owner, one still
 * waiting and one refused.
 */
async function seedDiscounts(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const [branch] = await listBranches(tx);
  if (!branch) throw new Error('The demo clinic is not seeded');
  const staff = (role: 'owner' | 'receptionist') =>
    id(`staff:${DEMO_STAFF.findIndex(([, each]) => each === role)}`);
  const at = new Date(now.getTime() - MINUTE);
  await setDiscountLimitRow(tx, { clinicId, role: 'receptionist', maxPercent: 10 });
  const services = await listServices(tx);
  const priceOf = (name: string) => services.find((one) => one.name === name);
  const dressing = priceOf('Dressing');
  if (dressing) {
    await demoBill(tx, context, [1, 0], [dressing.name], at, {
      paise: Math.floor(dressing.pricePaise / 10),
      reason: 'Senior citizen',
    });
  }

  const ask = async (who: Who, name: string, share: number, reason: string) => {
    const item = priceOf(name);
    if (!item) return undefined;
    return addDiscountRequest(tx, {
      clinicId,
      patientId: patientOf(context, who),
      branchId: branch.id,
      membershipId: staff('receptionist'),
      asked: [{ kind: 'service', serviceId: item.id, quantity: 1, pricePaise: item.pricePaise }],
      items: [`1 × ${item.name}`],
      grossPaise: item.pricePaise,
      discountPaise: Math.floor(item.pricePaise * share),
      reason,
      date: dayFrom(now, 0),
      askedAt: at,
    });
  };
  await ask([2, 0], 'ECG', 0.5, 'Cannot pay the whole amount today');
  const refused = await ask([3, 0], 'Nebulisation', 1, 'Relative of a staff member');
  if (refused) {
    await addDiscountDecision(tx, {
      clinicId,
      requestId: refused,
      membershipId: staff('owner'),
      approved: false,
      decidedAt: now,
    });
  }
}

/**
 * Corrections at the counter: a bill cancelled by a credit note with part of its money given back,
 * and a payment typed wrongly and struck off, leaving its bill due.
 */
async function seedCorrections(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const staff = (role: 'owner' | 'receptionist') =>
    id(`staff:${DEMO_STAFF.findIndex(([, each]) => each === role)}`);
  const date = dayFrom(now, 0);
  const at = new Date(now.getTime() - MINUTE);
  const cash = (who: Who, branchId: string, billId: string, amountPaise: number) =>
    addPayments(tx, [
      {
        clinicId,
        patientId: patientOf(context, who),
        branchId,
        membershipId: staff('receptionist'),
        billId,
        method: 'cash',
        amountPaise,
        reference: null,
        toVerify: false,
        date,
        receivedAt: at,
      },
    ]);

  const wrong = await demoBill(tx, context, [3, 0], ['ECG'], at);
  if (wrong) {
    await cash([3, 0], wrong.branchId, wrong.billId, wrong.totalPaise);
    const series = creditNoteSeries(wrong.branchId, 'H');
    const year = financialYear(date);
    const sequence = (await lastCreditNoteSequence(tx, series, year)) + 1;
    const { billId, branchId, totalPaise, taxablePaise, cgstPaise, sgstPaise } = wrong;
    await addCreditNote(tx, {
      clinicId,
      billId,
      patientId: patientOf(context, [3, 0]),
      branchId,
      membershipId: staff('owner'),
      series,
      financialYear: year,
      sequence,
      number: billNumber(series, year, sequence),
      date,
      issuedAt: at,
      reason: 'ECG was not done',
      totalPaise,
      taxablePaise,
      cgstPaise,
      sgstPaise,
    });
    await addRefund(tx, {
      clinicId,
      patientId: patientOf(context, [3, 0]),
      branchId,
      membershipId: staff('receptionist'),
      method: 'cash',
      amountPaise: Math.floor(totalPaise / 2),
      reference: null,
      reason: 'Patient asked for part of it back',
      date,
      refundedAt: at,
    });
  }

  const mistyped = await demoBill(tx, context, [4, 0], ['Dressing'], at);
  if (mistyped) {
    const [entry] = await cash([4, 0], mistyped.branchId, mistyped.billId, mistyped.totalPaise);
    if (entry) {
      await addPaymentCheck(tx, {
        clinicId,
        paymentId: entry.id,
        membershipId: staff('owner'),
        received: false,
        reason: 'Entered on the wrong bill',
        checkedAt: at,
      });
    }
  }
}

/**
 * Money at the counter: a split payment with UPI still to verify, a card payment, an advance and
 * part of it used, and money still due. The UPI ID belongs to no bank.
 */
async function seedPayments(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const [branch] = await listBranches(tx);
  if (!branch) throw new Error('The demo clinic is not seeded');
  await setUpiAccount(tx, { clinicId, branchId: branch.id, upiId: 'sahyadri.demo@example' });
  const membershipId = id(`staff:${DEMO_STAFF.findIndex(([, role]) => role === 'receptionist')}`);
  const billOf = async (who: Who) => (await billsFor(tx, [patientOf(context, who)])).at(-1);
  const pay = (
    who: Who,
    billId: string | null,
    method: 'cash' | 'upi' | 'card',
    amountPaise: number,
    { reference = null as string | null, toVerify = false } = {},
  ) =>
    addPayments(tx, [
      {
        clinicId,
        patientId: patientOf(context, who),
        branchId: branch.id,
        membershipId,
        billId,
        method,
        amountPaise,
        reference,
        toVerify,
        date: dayFrom(now, 0),
        receivedAt: new Date(now.getTime() - MINUTE),
      },
    ]);

  const split = await billOf([0, 0]);
  if (split) {
    const cash = Math.floor(split.totalPaise / 2);
    await pay([0, 0], split.id, 'cash', cash);
    await pay([0, 0], split.id, 'upi', split.totalPaise - cash, { toVerify: true });
  }
  const card = await billOf([1, 0]);
  if (card) await pay([1, 0], card.id, 'card', card.totalPaise, { reference: 'SLIP-0042' });
  await pay([2, 0], null, 'cash', 20_000);
  const part = await billOf([2, 0]);
  if (part) {
    await addAdvanceUse(tx, {
      clinicId,
      patientId: patientOf(context, [2, 0]),
      billId: part.id,
      membershipId,
      amountPaise: Math.min(5_000, part.totalPaise),
      usedAt: new Date(now.getTime() - MINUTE),
    });
  }
}

/**
 * Money paid out: an invented medicine supplier, lab and landlord, with rent still owed, a supplier's
 * bill partly paid, petty cash from the drawer and one entry made twice and struck off. A clinic
 * that already has vendors is left alone.
 */
async function seedExpenses(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  if ((await listVendors(tx)).length > 0) return;
  const [branch] = await listBranches(tx);
  if (!branch) throw new Error('The demo clinic is not seeded');
  const branchId = branch.id;
  const staff = (role: 'accountant' | 'receptionist' | 'owner') =>
    id(`staff:${DEMO_STAFF.findIndex(([, each]) => each === role)}`);
  const owner = staff('owner');
  const desk = staff('receptionist');
  const gstin = (first14: string) => `${first14}${gstinCheckCharacter(first14)}`;
  const vendor = (name: string, number: string | null) =>
    addVendor(tx, { clinicId, name, phone: null, gstin: number });
  const supplier = await vendor('Sahyadri Medical Distributors', gstin('27AABCS1234D1Z'));
  const lab = await vendor('Deccan Diagnostics Lab', null);
  const landlord = await vendor('Kulkarni Estates', null);

  const spend = async (
    daysAgo: number,
    row: {
      vendorId?: string;
      vendorGstin?: string;
      category: 'medicines' | 'lab' | 'rent' | 'supplies';
      description: string;
      billNumber?: string;
      amountPaise: number;
      gstPaise?: number;
      by: string;
    },
    paid?: { method: 'cash' | 'upi' | 'bank'; amountPaise: number; reference?: string },
  ) => {
    const date = dayFrom(now, -daysAgo);
    const at = new Date(now.getTime() - daysAgo * 24 * 60 * MINUTE - 2 * MINUTE);
    const { by, gstPaise = 0, ...details } = row;
    const expenseId = await addExpense(tx, {
      clinicId,
      branchId,
      membershipId: by,
      ...details,
      gstPaise,
      billDate: date,
      recordedAt: at,
    });
    const paymentId =
      paid &&
      (await addExpensePayment(tx, {
        clinicId,
        expenseId,
        branchId,
        membershipId: by,
        ...paid,
        date,
        paidAt: at,
      }));
    return { expenseId, paymentId, at };
  };

  await spend(
    6,
    {
      vendorId: supplier,
      vendorGstin: gstin('27AABCS1234D1Z'),
      category: 'medicines',
      description: 'Dressing material and injections',
      billNumber: 'SMD/2291',
      amountPaise: 1_180_000,
      gstPaise: 56_190,
      by: owner,
    },
    { method: 'bank', amountPaise: 500_000, reference: 'NEFT 40912' },
  );
  await spend(
    3,
    {
      vendorId: lab,
      category: 'lab',
      description: 'Tests sent out last month',
      billNumber: 'DDL-118',
      amountPaise: 245_000,
      by: owner,
    },
    { method: 'upi', amountPaise: 245_000, reference: '700000000451' },
  );
  await spend(1, {
    vendorId: landlord,
    category: 'rent',
    description: 'Clinic rent for the month',
    amountPaise: 2_500_000,
    by: owner,
  });
  await spend(
    1,
    { category: 'supplies', description: 'Tea and milk', amountPaise: 12_000, by: desk },
    { method: 'cash', amountPaise: 12_000 },
  );
  const water = { category: 'supplies' as const, description: 'Drinking water cans', by: desk };
  await spend(0, { ...water, amountPaise: 18_000 }, { method: 'cash', amountPaise: 18_000 });
  const twice = await spend(
    0,
    { ...water, amountPaise: 18_000 },
    { method: 'cash', amountPaise: 18_000 },
  );
  const strike = { clinicId, membershipId: owner, reason: 'Entered twice', struckAt: twice.at };
  await addExpenseStrike(tx, { ...strike, paymentId: twice.paymentId });
  await addExpenseStrike(tx, { ...strike, expenseId: twice.expenseId });
}

/** The 1st to the 28th of the month before this one, at noon. */
function lastMonthAt(now: Date, day: string) {
  const first = Date.parse(`${dayFrom(now, 0).slice(0, 7)}-01`);
  const month = momentInIndia(new Date(first - DAY)).date.slice(0, 7);
  return new Date(`${month}-${day}T12:00:00+05:30`);
}

/**
 * Last month's bills, paid there and then, so the GST report and the Tally files have a month to
 * show. Raised before today's, so the numbers run in date order.
 */
async function seedLastMonthBills(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const membershipId = id(`staff:${DEMO_STAFF.findIndex(([, role]) => role === 'receptionist')}`);
  const bills: { who: Who; names: string[]; method: 'upi' | 'card' }[] = [
    { who: [0, 0], names: ['Dressing', 'Injection charge'], method: 'upi' },
    { who: [1, 0], names: ['ECG', 'Copy of records'], method: 'card' },
    { who: [2, 0], names: ['Nebulisation'], method: 'upi' },
  ];
  for (const [n, { who, names, method }] of bills.entries()) {
    const at = lastMonthAt(now, `1${String(n)}`);
    const bill = await demoBill(tx, context, who, names, at);
    if (!bill || bill.totalPaise === 0) continue;
    await addPayments(tx, [
      {
        clinicId,
        patientId: patientOf(context, who),
        branchId: bill.branchId,
        membershipId,
        billId: bill.billId,
        method,
        amountPaise: bill.totalPaise,
        reference: `6000000005${String(n)}1`,
        toVerify: false,
        date: dayFrom(at, 0),
        receivedAt: at,
      },
    ]);
  }
}

/** A supplier's bill of last month with its tax, paid from the bank. */
async function seedLastMonthExpense(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const [branch] = await listBranches(tx);
  const supplier = (await listVendors(tx)).find((one) => one.gstin !== null);
  if (!branch || !supplier) return;
  const owner = id(`staff:${DEMO_STAFF.findIndex(([, role]) => role === 'owner')}`);
  const at = lastMonthAt(now, '08');
  const common = { clinicId, branchId: branch.id, membershipId: owner };
  const expenseId = await addExpense(tx, {
    ...common,
    vendorId: supplier.id,
    vendorGstin: supplier.gstin,
    category: 'supplies',
    description: 'Gloves, masks and syringes',
    billNumber: 'SMD/2140',
    amountPaise: 472_000,
    gstPaise: 22_476,
    billDate: dayFrom(at, 0),
    recordedAt: at,
  });
  await addExpensePayment(tx, {
    ...common,
    expenseId,
    method: 'bank',
    amountPaise: 472_000,
    reference: 'NEFT 38110',
    date: dayFrom(at, 0),
    paidAt: at,
  });
}

/**
 * Insurance paperwork: two policies, a claim submitted with the papers a doctor attached to it,
 * and one still to be sent. All invented.
 */
async function seedInsurance(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const staff = (role: 'owner' | 'receptionist' | 'doctor') =>
    id(`staff:${DEMO_STAFF.findIndex(([, one]) => one === role)}`);
  const desk = staff('receptionist');
  const at = lastMonthAt(now, '20');
  const claimants = [
    {
      who: [0, 0] as Who,
      insurer: 'Sahyadri General Insurance (invented)',
      tpa: 'Demo TPA Services',
      policyNumber: 'SGI/OPD/2026/00417',
      validTo: dayFrom(now, 200),
      sent: true,
    },
    {
      who: [1, 0] as Who,
      insurer: 'Deccan Health Cover (invented)',
      tpa: null,
      policyNumber: 'DHC-7781-2205',
      validTo: null,
      sent: false,
    },
  ];
  for (const { who, insurer, tpa, policyNumber, validTo, sent } of claimants) {
    const patientId = patientOf(context, who);
    const [patient] = await currentPatients(tx, [patientId]);
    const bill = (await billsFor(tx, [patientId])).findLast((one) => one.totalPaise > 0);
    if (!patient || !bill) continue;
    const policy = {
      insurer,
      tpa,
      policyNumber,
      memberId: null,
      holderName: patient.fullName,
      relation: 'self' as const,
      employer: null,
      validFrom: validTo && dayFrom(now, -165),
      validTo,
    };
    const policyId = await addPolicy(tx, { clinicId, patientId, ...policy });
    const claimId = await addClaim(tx, {
      clinicId,
      patientId,
      branchId: bill.branchId,
      membershipId: desk,
      policyId,
      policy,
      billIds: [bill.id],
      claimedPaise: bill.totalPaise,
      preparedAt: at,
    });
    const event = { clinicId, claimId, membershipId: desk };
    await addClaimEvent(tx, { ...event, status: 'prepared', date: dayFrom(at, 0), at });
    if (!sent) continue;
    const later = new Date(at.getTime() + 3_600_000);
    await addClaimEvent(tx, {
      ...event,
      status: 'submitted',
      date: dayFrom(later, 0),
      reference: 'SGI-C-55012',
      at: later,
    });
    const [signed] = await signedFor(tx, [patientId]);
    await addClaimRelease(tx, {
      clinicId,
      claimId,
      membershipId: staff('doctor'),
      diagnosis: 'Minor wound, dressed (invented)',
      prescriptionIds: signed ? [signed.id] : [],
      certificateIds: [],
      releasedAt: later,
    });
  }
}

/**
 * The cash drawer: yesterday counted a little short, with the reason, and today opened with what
 * was left. A day someone has already used is left alone.
 */
async function seedCash(tx: TenantTx, context: SeedContext, now: Date) {
  const { clinicId, id } = context;
  const [branch] = await listBranches(tx);
  if (!branch) throw new Error('The demo clinic is not seeded');
  const branchId = branch.id;
  const membershipId = id(`staff:${DEMO_STAFF.findIndex(([, role]) => role === 'receptionist')}`);
  const yesterday = dayFrom(now, -1);
  const today = dayFrom(now, 0);

  let left = (await cashCountsOn(tx, yesterday)).find((one) => one.branchId === branchId);
  if (!left) {
    // No payment of an earlier demo day was struck off, so all its cash counts.
    const total = (rows: { method: string; amountPaise: number }[]) =>
      rows.reduce((sum, one) => sum + (one.method === 'cash' ? one.amountPaise : 0), 0);
    const receivedPaise = total(
      (await paymentsOn(tx, yesterday)).filter((one) => one.branchId === branchId),
    );
    const returnedPaise = total(
      (await refundsOn(tx, yesterday)).filter((one) => one.branchId === branchId),
    );
    const openingPaise = 200_000;
    const paidOutPaise = (await expensePaymentsOn(tx, yesterday))
      .filter((one) => one.branchId === branchId && one.method === 'cash')
      .reduce((sum, one) => sum + one.amountPaise, 0);
    await addCashCount(tx, {
      clinicId,
      branchId,
      membershipId,
      date: yesterday,
      openingPaise,
      receivedPaise,
      returnedPaise,
      paidOutPaise,
      countedPaise: Math.max(
        openingPaise + receivedPaise - returnedPaise - paidOutPaise - 5_000,
        0,
      ),
      reason: 'A note could not be found',
      countedAt: new Date(now.getTime() - 24 * 60 * MINUTE),
    });
    left = (await cashCountsOn(tx, yesterday)).find((one) => one.branchId === branchId);
  }

  if (left && !(await cashOpeningsOn(tx, today)).some((one) => one.branchId === branchId)) {
    await addCashOpening(tx, {
      clinicId,
      branchId,
      membershipId,
      date: today,
      openingPaise: left.countedPaise,
      carriedPaise: left.countedPaise,
      reason: null,
      recordedAt: new Date(now.getTime() - MINUTE),
    });
  }
}

export function demoActivitySeeds(now: Date): Seed[] {
  return [
    {
      name: 'demo-paper',
      run: (tx, context) => seedPaper(tx, context, now),
    },
    {
      name: 'demo-paper-read',
      run: (tx, context) => seedReadPaper(tx, context, now),
    },
    {
      name: 'demo-paper-checked',
      run: (tx, context) => seedCheckedPaper(tx, context, now),
    },
    {
      name: 'demo-history',
      async run(tx, context) {
        await seedRecords(tx, context);
        await seedVisits(tx, context, now);
        await seedGrowth(tx, context, now);
        await seedDocuments(tx, context, now);
        await seedDoctorsOwn(tx, context, now);
      },
    },
    {
      name: `demo-day:${dayFrom(now, 0)}`,
      async run(tx, context) {
        await seedQueue(tx, context, now);
        await seedBookings(tx, context, now);
      },
    },
    {
      name: 'demo-last-month-bills',
      run: (tx, context) => seedLastMonthBills(tx, context, now),
    },
    {
      name: `demo-bills:${dayFrom(now, 0)}`,
      run: (tx, context) => seedBills(tx, context, now),
    },
    {
      name: `demo-discounts:${dayFrom(now, 0)}`,
      run: (tx, context) => seedDiscounts(tx, context, now),
    },
    {
      name: 'demo-payments',
      run: (tx, context) => seedPayments(tx, context, now),
    },
    {
      name: 'demo-corrections',
      run: (tx, context) => seedCorrections(tx, context, now),
    },
    {
      name: 'demo-expenses',
      run: (tx, context) => seedExpenses(tx, context, now),
    },
    {
      name: 'demo-last-month-expense',
      run: (tx, context) => seedLastMonthExpense(tx, context, now),
    },
    {
      name: 'demo-insurance',
      run: (tx, context) => seedInsurance(tx, context, now),
    },
    {
      name: `demo-cash:${dayFrom(now, 0)}`,
      run: (tx, context) => seedCash(tx, context, now),
    },
  ];
}

/** Needs `seedDemoClinic` first. Each new day's start adds that day's queue and bookings. */
export function seedDemoActivity(database: Database, now = new Date()): Promise<string[]> {
  return runSeeds(database, DEMO_CLINIC_ID, demoActivitySeeds(now));
}
