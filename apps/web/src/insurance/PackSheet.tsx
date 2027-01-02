/**
 * The printed claim papers: our own claim form filled from the records, then each bill, and the
 * prescriptions and certificates a doctor released. It is in English, like other documents, and is
 * handed to the browser, which also saves it as a PDF.
 */
import type { ClaimPack, PackBill } from '@clinickel/contracts';
import { formatDate, formatMoney, messages } from '@clinickel/i18n';
import type { ReactNode } from 'react';
import { CertificatePage } from '../certificates/CertificateSheet.tsx';
import { usePrintedSheet } from '../documents/PrintedSheet.tsx';
import { ageText } from '../patients/describe.ts';
import { PrescriptionPage } from '../prescriptions/PrintSheet.tsx';

const money = (paise: number) => formatMoney('en', paise);

function Line({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="flex gap-3 border-b border-black py-1">
      <dt className="w-56 shrink-0">{label}</dt>
      {/* Left blank to be written in where the clinic does not know. */}
      <dd className="min-h-6 flex-1 font-medium">{children}</dd>
    </div>
  );
}

function ClinicHead({ pack, bill }: { pack: ClaimPack; bill: PackBill }) {
  const { branch, gstin } = bill.sheet;
  return (
    <header className="border-b-2 border-black pb-3">
      <p className="text-heading">{pack.clinicName}</p>
      <p>
        {branch.address}, {branch.city}, {branch.state} {branch.pinCode} · {branch.phone}
      </p>
      {gstin && (
        <p>
          {messages.en.insurance.sheet.gstin}: {gstin}
        </p>
      )}
    </header>
  );
}

function Form({ pack, first }: { pack: ClaimPack; first: PackBill }) {
  const t = messages.en;
  const words = t.insurance.sheet;
  const { claim, patient, doctor } = pack;
  const { policy } = claim;
  const day = (date: string) => formatDate('en', date);
  const reference = claim.history.findLast((one) => one.reference !== null)?.reference;
  return (
    <article className="ck-user-text p-6" lang="en">
      <ClinicHead pack={pack} bill={first} />
      <h1 className="py-3 text-center text-heading">{words.title}</h1>
      <dl>
        <Line label={words.insurer}>{policy.insurer}</Line>
        <Line label={words.tpa}>{policy.tpa}</Line>
        <Line label={words.policyNumber}>{policy.policyNumber}</Line>
        <Line label={words.memberId}>{policy.memberId}</Line>
        <Line label={words.holder}>{policy.holderName}</Line>
        <Line label={words.relation}>{t.insurance.relations[policy.relation]}</Line>
        <Line label={words.employer}>{policy.employer}</Line>
        <Line label={words.period}>
          {policy.validFrom &&
            policy.validTo &&
            `${day(policy.validFrom)} – ${day(policy.validTo)}`}
        </Line>
        <Line label={words.insurerRef}>{reference}</Line>
        <Line label={words.patient}>
          {patient.name} · {t.patients.sexes[patient.sex]} · {ageText('en', t, patient, first.date)}
        </Line>
        <Line label={words.phone}>{patient.phone}</Line>
        <Line label={words.doctor}>{doctor?.name}</Line>
        <Line label={words.registration}>{doctor?.registrationNumber}</Line>
        <Line label={words.diagnosis}>{pack.diagnosis}</Line>
      </dl>
      <table className="mt-3 w-full text-left">
        <thead>
          <tr className="border-b border-black">
            <th>{words.bill}</th>
            <th>{words.date}</th>
            <th className="px-4 text-right">{words.paid}</th>
            <th className="text-right">{words.amount}</th>
          </tr>
        </thead>
        <tbody>
          {pack.bills.map((bill) => (
            <tr key={bill.id}>
              <td>{bill.number}</td>
              <td>{day(bill.date)}</td>
              <td className="px-4 text-right">{money(bill.paidPaise)}</td>
              <td className="text-right">{money(bill.totalPaise)}</td>
            </tr>
          ))}
          <tr className="border-t border-black font-medium">
            <th colSpan={3}>{words.total}</th>
            <td className="text-right">{money(claim.claimedPaise)}</td>
          </tr>
        </tbody>
      </table>
      <div className="grid grid-cols-2 gap-4 pt-3">
        <div>
          <p className="font-medium">{words.checklist}</p>
          <ul>
            <li>{words.bills(pack.bills.length)}</li>
            <li>{words.prescriptions(pack.prescriptions.length)}</li>
            <li>{words.certificates(pack.certificates.length)}</li>
          </ul>
        </div>
        <div>
          <p className="font-medium">{words.attach}</p>
          <ul>
            {words.byHand.map((item) => (
              <li key={item}>☐ {item}</li>
            ))}
          </ul>
        </div>
      </div>
      <p className="pt-3">{words.declaration}</p>
      <div className="flex justify-between gap-6 pt-12">
        <p className="min-w-56 border-t border-black pt-1">{words.holderSignature}</p>
        <p className="min-w-56 border-t border-black pt-1">{words.doctorSignature}</p>
      </div>
    </article>
  );
}

function BillPage({ pack, bill }: { pack: ClaimPack; bill: PackBill }) {
  const words = messages.en.insurance.sheet;
  const tax = bill.lines.reduce((total, one) => total + one.cgstPaise + one.sgstPaise, 0);
  return (
    <article className="ck-user-text break-before-page p-6" lang="en">
      <ClinicHead pack={pack} bill={bill} />
      <h1 className="pt-3 text-center text-heading">{words.documents[bill.document]}</h1>
      <div className="flex justify-between gap-6 py-3">
        <p>
          {words.patient}: <span className="font-medium">{bill.sheet.patientName}</span>
        </p>
        <p>
          {bill.number} · {formatDate('en', bill.date)}
        </p>
      </div>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-black">
            <th>{words.description}</th>
            <th className="text-right">{words.quantity}</th>
            <th className="text-right">{words.amount}</th>
          </tr>
        </thead>
        <tbody>
          {bill.lines.map((line, index) => (
            <tr key={index}>
              <td>{line.description}</td>
              <td className="text-right">{line.quantity}</td>
              <td className="text-right">{money(line.amountPaise)}</td>
            </tr>
          ))}
          <tr className="border-t border-black font-medium">
            <th colSpan={2}>{words.amount}</th>
            <td className="text-right">{money(bill.totalPaise)}</td>
          </tr>
        </tbody>
      </table>
      {bill.discountPaise > 0 && (
        <p>
          {words.discount}: {money(bill.discountPaise)}
        </p>
      )}
      {tax > 0 && <p>{words.gst(money(tax))}</p>}
      <p>
        {words.paid}: {money(bill.paidPaise)}
      </p>
    </article>
  );
}

function Pack({
  pack,
  logo,
  address,
}: {
  pack: ClaimPack;
  logo: string | null;
  address: (code: string) => string | undefined;
}) {
  const [first] = pack.bills;
  return (
    <div className="ck-slip">
      {first && <Form pack={pack} first={first} />}
      {pack.bills.map((bill) => (
        <BillPage key={bill.id} pack={pack} bill={bill} />
      ))}
      {pack.prescriptions.map((one) => (
        <PrescriptionPage key={one.id} one={one} logo={logo} className="break-before-page" />
      ))}
      {pack.certificates.map((one) => (
        <CertificatePage
          key={one.id}
          one={one}
          logo={logo}
          address={address(one.code)}
          className="break-before-page"
        />
      ))}
    </div>
  );
}

export function usePackPrinter(logo: string | null, address: (code: string) => string | undefined) {
  return usePrintedSheet<ClaimPack>(
    (pack) => `Claim ${pack.claim.policy.insurer} ${pack.patient.name}`,
    (pack) => <Pack pack={pack} logo={logo} address={address} />,
  );
}
