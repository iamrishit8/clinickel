/** The head and foot of a printed page. Its names and addresses come from the clinic's records. */
import type { LetterheadDetails } from '@clinickel/contracts';
import type { Clinic } from './useClinic.ts';

export function Letterhead({
  clinic,
  details,
  label,
}: {
  clinic: Clinic;
  details: LetterheadDetails;
  label: string;
}) {
  return (
    <section
      aria-label={label}
      className="ck-user-text flex flex-col gap-3 rounded-lg border border-border-strong bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        {details.logo && <img src={details.logo} alt="" className="max-h-16 max-w-32" />}
        <div>
          <p className="text-heading">{clinic.name}</p>
          {details.tagline && <p className="text-muted">{details.tagline}</p>}
        </div>
      </div>
      <ul className="flex flex-col gap-1">
        {clinic.setup.doctors
          .filter((doctor) => doctor.active)
          .map((doctor) => (
            <li key={doctor.staffId}>
              <span className="font-medium">{doctor.fullName}</span>
              {doctor.profile?.qualifications && `, ${doctor.profile.qualifications}`}
              <span className="text-muted"> · {doctor.registrationNumber}</span>
            </li>
          ))}
      </ul>
      <ul className="flex flex-col gap-1 border-b border-border pb-3 text-muted">
        {clinic.branches
          .filter((branch) => branch.active)
          .map((branch) => (
            <li key={branch.id}>
              {branch.address}, {branch.city}, {branch.state} {branch.pinCode} · {branch.phone}
            </li>
          ))}
      </ul>
      {details.footer && <p className="whitespace-pre-line text-muted">{details.footer}</p>}
    </section>
  );
}
