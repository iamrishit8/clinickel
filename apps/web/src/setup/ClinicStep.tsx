import { addBranchInput, renameClinicInput } from '@clinickel/contracts';
import { AppError, checkBranchRemains } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Checkbox, Dialog, TextField } from '@clinickel/ui';
import { useState, type FormEvent, type ReactElement } from 'react';
import { SaveBar } from './SaveBar.tsx';
import type { Branch, Clinic } from './useClinic.ts';
import { useSave } from './useSave.ts';

function NameForm({ name, onSaved }: { name: string; onSaved: () => void }) {
  const words = useI18n().t.setup;
  const { pending, error, save, clear } = useSave(onSaved);
  const [typed, setTyped] = useState(name);
  const [wrong, setWrong] = useState(false);
  function submit(event: FormEvent) {
    event.preventDefault();
    const read = renameClinicInput.safeParse({ name: typed });
    if (!read.success) return setWrong(true);
    void save('/api/identity/rename-clinic', read.data);
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <TextField
        label={words.clinicName}
        error={wrong ? words.needed : undefined}
        required
        maxLength={150}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setWrong(false);
          clear();
        }}
      />
      <SaveBar pending={pending} error={error} label={words.saveName} />
    </form>
  );
}

const FIELDS = ['name', 'address', 'city', 'state', 'pinCode', 'phone'] as const;
type Field = (typeof FIELDS)[number];

function BranchForm({
  clinic,
  branch,
  onDone,
}: {
  clinic: Clinic;
  branch?: Branch;
  onDone: () => void;
}) {
  const words = useI18n().t.setup;
  const { pending, error, save, clear } = useSave(onDone);
  const [typed, setTyped] = useState<Record<Field, string>>(
    () =>
      Object.fromEntries(FIELDS.map((field) => [field, branch?.[field] ?? ''])) as Record<
        Field,
        string
      >,
  );
  const [active, setActive] = useState(branch?.active ?? true);
  const [wrong, setWrong] = useState<string[]>([]);
  const changed = () => {
    setWrong([]);
    clear();
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    const read = addBranchInput.safeParse(typed);
    if (!read.success) return setWrong(read.error.issues.map((issue) => String(issue.path[0])));
    if (!branch) return void save('/api/identity/add-branch', read.data);
    const otherOpen = clinic.branches.filter((one) => one.active && one.id !== branch.id).length;
    try {
      checkBranchRemains(branch.active && !active, otherOpen);
    } catch (thrown) {
      if (!(thrown instanceof AppError)) throw thrown;
      return setWrong(['lastBranch']);
    }
    void save('/api/identity/update-branch', { ...read.data, branchId: branch.id, active });
  }

  const messages: Partial<Record<Field, string>> = {
    pinCode: words.badPinCode,
    phone: words.badContactNumber,
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      {FIELDS.map((field) => (
        <TextField
          key={field}
          label={words.branchFields[field]}
          error={wrong.includes(field) ? (messages[field] ?? words.needed) : undefined}
          required
          {...(field === 'phone' && { type: 'tel' })}
          {...(field === 'pinCode' && { inputMode: 'numeric' as const })}
          value={typed[field]}
          onChange={(event) => {
            setTyped({ ...typed, [field]: event.target.value });
            changed();
          }}
        />
      ))}
      {branch && (
        <Checkbox
          label={words.branchOpen}
          checked={active}
          onChange={(event) => {
            setActive(event.target.checked);
            changed();
          }}
        />
      )}
      {wrong.includes('lastBranch') && (
        <p role="alert" className="text-danger">
          {words.lastBranch}
        </p>
      )}
      <SaveBar pending={pending} error={error} />
    </form>
  );
}

function BranchDialog({
  title,
  trigger,
  clinic,
  branch,
  onSaved,
}: {
  title: string;
  trigger: ReactElement;
  clinic: Clinic;
  branch?: Branch;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog title={title} trigger={trigger} open={open} onOpenChange={setOpen}>
      <BranchForm
        clinic={clinic}
        {...(branch && { branch })}
        onDone={() => {
          setOpen(false);
          onSaved();
        }}
      />
    </Dialog>
  );
}

export function ClinicStep({ clinic, refresh }: { clinic: Clinic; refresh: () => void }) {
  const words = useI18n().t.setup;
  return (
    <div className="flex flex-col gap-4">
      <NameForm name={clinic.name} onSaved={refresh} />
      <h2 className="text-heading">{words.branches}</h2>
      <ul aria-label={words.branches} className="flex flex-col gap-2">
        {clinic.branches.map((branch) => (
          <li
            key={branch.id}
            className="ck-user-text flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3"
          >
            <div>
              <p className="font-medium">
                {branch.name}
                {!branch.active && <span className="text-muted"> · {words.closedBranch}</span>}
              </p>
              <p className="text-muted">
                {branch.address}, {branch.city} {branch.pinCode} · {branch.phone}
              </p>
            </div>
            <BranchDialog
              title={words.changeBranch}
              trigger={
                <Button aria-label={`${words.change}: ${branch.name}`}>{words.change}</Button>
              }
              clinic={clinic}
              branch={branch}
              onSaved={refresh}
            />
          </li>
        ))}
      </ul>
      <div>
        <BranchDialog
          title={words.addBranch}
          trigger={<Button>{words.addBranch}</Button>}
          clinic={clinic}
          onSaved={refresh}
        />
      </div>
    </div>
  );
}
