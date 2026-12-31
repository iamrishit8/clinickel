import { addStaffInput } from '@clinickel/contracts';
import { AppError, checkOwnerRemains, STAFF_ROLES, type StaffRole } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Checkbox, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { SaveBar } from './SaveBar.tsx';
import type { Clinic, Member } from './useClinic.ts';
import { useSave } from './useSave.ts';

type Wrong = 'fullName' | 'phone' | 'roles' | 'registrationNumber' | 'branches' | 'taken' | 'owner';

export function StaffForm({
  clinic,
  member,
  startRoles = [],
  onDone,
}: {
  clinic: Clinic;
  /** The person being changed; none to add one. */
  member?: Member;
  startRoles?: readonly StaffRole[];
  onDone: () => void;
}) {
  const { t } = useI18n();
  const words = t.setup;
  const { pending, error, save, clear } = useSave(onDone);
  const [fullName, setFullName] = useState(member?.fullName ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [roles, setRoles] = useState<readonly StaffRole[]>(member?.roles ?? startRoles);
  const [registration, setRegistration] = useState(member?.registrationNumber ?? '');
  const [branches, setBranches] = useState<Member['branches']>(member?.branches ?? 'all');
  const [active, setActive] = useState(member?.active ?? true);
  const [wrong, setWrong] = useState<Wrong[]>([]);

  const changed = () => {
    setWrong([]);
    clear();
  };
  const doctor = roles.includes('doctor');

  function submit(event: FormEvent) {
    event.preventDefault();
    const registrationNumber = registration.trim() || null;
    const read = addStaffInput.safeParse({
      fullName,
      phone,
      roles,
      registrationNumber,
      branches,
    });
    const found: Wrong[] = read.success ? [] : read.error.issues.map((i) => i.path[0] as Wrong);
    if (doctor && !registrationNumber) found.push('registrationNumber');
    if (read.success) {
      const others = clinic.staff.filter((other) => other.id !== member?.id);
      if (others.some((other) => other.phone === read.data.phone)) found.push('taken');
      if (member) {
        const owners = others.filter((o) => o.active && o.roles.includes('owner')).length;
        try {
          checkOwnerRemains(member, { ...read.data, active }, owners);
        } catch (thrown) {
          if (!(thrown instanceof AppError)) throw thrown;
          found.push('owner');
        }
      }
    }
    if (found.length > 0 || !read.success) return setWrong(found);
    void (member
      ? save('/api/identity/update-staff', { ...read.data, staffId: member.id, active })
      : save('/api/identity/add-staff', read.data));
  }

  const problem = (field: Wrong, text: string) => (wrong.includes(field) ? text : undefined);
  const open = clinic.branches.filter((branch) => branch.active);

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <TextField
        label={words.fullName}
        error={problem('fullName', words.needed)}
        autoComplete="off"
        required
        maxLength={120}
        value={fullName}
        onChange={(event) => {
          setFullName(event.target.value);
          changed();
        }}
      />
      <TextField
        label={t.access.phone}
        hint={words.phoneHelp}
        error={problem('phone', t.access.badPhone) ?? problem('taken', words.phoneTaken)}
        type="tel"
        autoComplete="off"
        required
        value={phone}
        onChange={(event) => {
          setPhone(event.target.value);
          changed();
        }}
      />
      <fieldset className="flex flex-wrap gap-x-4">
        <legend className="font-medium">{words.roles}</legend>
        {STAFF_ROLES.map((role) => (
          <Checkbox
            key={role}
            label={t.roles[role]}
            checked={roles.includes(role)}
            onChange={(event) => {
              setRoles(
                event.target.checked ? [...roles, role] : roles.filter((one) => one !== role),
              );
              changed();
            }}
          />
        ))}
      </fieldset>
      {wrong.includes('roles') && (
        <p role="alert" className="text-danger">
          {words.chooseRole}
        </p>
      )}
      <TextField
        label={words.registrationNumber}
        hint={words.registrationHelp}
        error={problem('registrationNumber', words.doctorNeedsNumber)}
        autoComplete="off"
        required={doctor}
        maxLength={60}
        value={registration}
        onChange={(event) => {
          setRegistration(event.target.value);
          changed();
        }}
      />
      {(open.length > 1 || branches !== 'all') && (
        <fieldset className="flex flex-wrap gap-x-4">
          <legend className="font-medium">{words.worksAt}</legend>
          <Checkbox
            label={words.allBranches}
            checked={branches === 'all'}
            onChange={(event) => {
              setBranches(event.target.checked ? 'all' : []);
              changed();
            }}
          />
          {branches !== 'all' &&
            clinic.branches.map((branch) => (
              <Checkbox
                key={branch.id}
                label={branch.name}
                checked={branches.includes(branch.id)}
                onChange={(event) => {
                  setBranches(
                    event.target.checked
                      ? [...branches, branch.id]
                      : branches.filter((id) => id !== branch.id),
                  );
                  changed();
                }}
              />
            ))}
        </fieldset>
      )}
      {wrong.includes('branches') && (
        <p role="alert" className="text-danger">
          {words.chooseBranch}
        </p>
      )}
      {member && (
        <Checkbox
          label={words.works}
          checked={active}
          onChange={(event) => {
            setActive(event.target.checked);
            changed();
          }}
        />
      )}
      {wrong.includes('owner') && (
        <p role="alert" className="text-danger">
          {words.lastOwner}
        </p>
      )}
      <SaveBar pending={pending} error={error} />
    </form>
  );
}
