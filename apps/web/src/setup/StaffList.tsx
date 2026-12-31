import type { StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, Dialog, EmptyState } from '@clinickel/ui';
import { useState, type ReactElement } from 'react';
import { StaffForm } from './StaffForm.tsx';
import type { Clinic, Member } from './useClinic.ts';
import { useSave } from './useSave.ts';

function FormDialog({
  title,
  trigger,
  clinic,
  member,
  startRoles,
  onSaved,
}: {
  title: string;
  trigger: ReactElement;
  clinic: Clinic;
  member?: Member;
  startRoles?: readonly StaffRole[];
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog title={title} trigger={trigger} open={open} onOpenChange={setOpen}>
      <StaffForm
        clinic={clinic}
        {...(member && { member })}
        {...(startRoles && { startRoles })}
        onDone={() => {
          setOpen(false);
          onSaved();
        }}
      />
    </Dialog>
  );
}

/** Another owner who has lost their authenticator adds a new one at their next sign-in. */
function ResetAuthenticator({ member, onDone }: { member: Member; onDone: () => void }) {
  const words = useI18n().t.setup;
  const { pending, error, save } = useSave(onDone);
  return (
    <>
      <ConfirmDialog
        title={words.resetAuthenticator}
        description={words.resetAuthenticatorAsk(member.fullName)}
        confirmLabel={words.resetAuthenticator}
        destructive
        trigger={
          <Button disabled={pending} aria-label={`${words.resetAuthenticator}: ${member.fullName}`}>
            {words.resetAuthenticator}
          </Button>
        }
        onConfirm={() => void save('/api/identity/reset-second-factor', { staffId: member.id })}
      />
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </>
  );
}

export function StaffList({
  clinic,
  staffId,
  refresh,
  doctorsOnly = false,
}: {
  clinic: Clinic;
  /** The person looking. */
  staffId: string;
  refresh: () => void;
  doctorsOnly?: boolean;
}) {
  const { t } = useI18n();
  const words = t.setup;
  const people = doctorsOnly
    ? clinic.staff.filter((member) => member.roles.includes('doctor'))
    : clinic.staff;
  const add = doctorsOnly ? words.addDoctor : words.addPerson;
  return (
    <div className="flex flex-col gap-3">
      {people.length === 0 ? (
        <EmptyState title={words.noDoctors} description={words.noDoctorsHelp} />
      ) : (
        <ul
          aria-label={doctorsOnly ? words.steps.doctors : words.people}
          className="flex flex-col gap-2"
        >
          {people.map((member) => (
            <li
              key={member.id}
              className="ck-user-text flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3"
            >
              <div>
                <p className="font-medium">
                  {member.fullName}
                  {!member.active && <span className="text-muted"> · {words.notWorking}</span>}
                </p>
                <p className="text-muted">
                  {member.roles.map((role) => t.roles[role]).join(', ')} · {member.phone}
                  {member.registrationNumber && ` · ${member.registrationNumber}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <FormDialog
                  title={words.changePerson}
                  trigger={
                    <Button aria-label={`${words.change}: ${member.fullName}`}>
                      {words.change}
                    </Button>
                  }
                  clinic={clinic}
                  member={member}
                  onSaved={refresh}
                />
                {!doctorsOnly && member.roles.includes('owner') && member.id !== staffId && (
                  <ResetAuthenticator member={member} onDone={refresh} />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div>
        <FormDialog
          title={add}
          trigger={<Button>{add}</Button>}
          clinic={clinic}
          {...(doctorsOnly && { startRoles: ['doctor'] })}
          onSaved={refresh}
        />
      </div>
    </div>
  );
}
