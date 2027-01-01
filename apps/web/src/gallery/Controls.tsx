import {
  Button,
  Checkbox,
  CommandPalette,
  ConfirmDialog,
  Dialog,
  DialogClose,
  Menu,
  SearchPicker,
  SelectField,
  Tabs,
  TextArea,
  TextField,
  useToast,
} from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { GallerySection } from './GallerySection.tsx';

const SALTS = ['Amoxicillin', 'Amlodipine', 'Paracetamol'];

function PickerSample() {
  const [query, setQuery] = useState('');
  const typed = query.trim().toLowerCase();
  const items = typed ? SALTS.filter((salt) => salt.toLowerCase().startsWith(typed)) : [];
  return (
    <SearchPicker<string>
      label="Search picker"
      hint="Try “am”."
      query={query}
      onQueryChange={setQuery}
      items={items}
      itemKey={(salt) => salt}
      itemLabel={(salt) => salt}
      renderItem={(salt) => salt}
      onPick={setQuery}
      status={typed && items.length === 0 ? 'Nothing matches.' : undefined}
      pickFirst
    />
  );
}

export function Controls() {
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [saves, setSaves] = useState(0);
  const [saving, setSaving] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    if (!name) return setError('Enter the patient’s name.');
    setError(undefined);
    setOpen(false);
    show({ tone: 'success', title: `${name} added` });
  }

  return (
    <GallerySection id="components" title="Components">
      <div className="flex flex-wrap gap-3">
        <Button variant="primary">Primary</Button>
        <Button>Secondary</Button>
        <Button variant="quiet">Quiet</Button>
        <Button variant="danger">Danger</Button>
        <Button disabled>Disabled</Button>
        <Button
          pending={saving}
          onClick={() => {
            setSaving(true);
            setSaves((count) => count + 1);
          }}
        >
          {saving ? 'Saving…' : 'Save once'}
        </Button>
        <p className="self-center text-muted">Saved {saves} times</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Phone number" type="tel" inputMode="numeric" hint="10 digits" />
        <SelectField
          label="Doctor"
          placeholder="Choose a doctor"
          options={[
            { value: 'rao', label: 'Dr. Rao' },
            { value: 'khan', label: 'Dr. Khan' },
            { value: 'away', label: 'Dr. Sen (on leave)', disabled: true },
          ]}
        />
        <TextArea label="Complaint" />
        <TextField label="Age" defaultValue="640" error="Enter an age from 0 to 120." />
        <Checkbox label="Send reminders on WhatsApp" />
        <PickerSample />
      </div>

      <div className="flex flex-wrap gap-3">
        <Dialog
          title="New patient"
          description="Only the name is needed now."
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            setError(undefined);
          }}
          trigger={<Button variant="primary">New patient</Button>}
        >
          <form noValidate onSubmit={register} className="flex flex-col gap-3">
            <TextField label="Name" name="name" required error={error} autoComplete="off" />
            <div className="flex justify-end gap-3">
              <DialogClose>Cancel</DialogClose>
              <Button type="submit" variant="primary">
                Add patient
              </Button>
            </div>
          </form>
        </Dialog>
        <ConfirmDialog
          title="Cancel this appointment?"
          description="Token A-014 will be released and the patient told."
          confirmLabel="Cancel appointment"
          cancelLabel="Keep it"
          destructive
          trigger={<Button>Cancel appointment…</Button>}
          onConfirm={() =>
            show({
              tone: 'info',
              title: 'Appointment cancelled',
              action: {
                label: 'Undo',
                onSelect: () => show({ tone: 'success', title: 'Appointment restored' }),
              },
            })
          }
        />
        <Menu
          trigger={<Button>Token actions</Button>}
          items={[
            { label: 'Call in', onSelect: () => show({ tone: 'success', title: 'Called in' }) },
            { label: 'Print token', onSelect: () => undefined, disabled: true },
            {
              label: 'Mark no-show',
              danger: true,
              onSelect: () => show({ tone: 'warning', title: 'Marked as no-show' }),
            },
          ]}
        />
        <Button
          onClick={() =>
            show({
              tone: 'danger',
              title: 'Not printed',
              description: 'Check that the printer is on.',
            })
          }
        >
          Show a problem
        </Button>
        <Button onClick={() => setPaletteOpen(true)}>Command palette</Button>
        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          commands={['Go to Queue', 'Go to Patients', 'Go to Billing'].map((label) => ({
            id: label,
            label,
            run: () => show({ tone: 'info', title: label }),
          }))}
        />
      </div>

      <Tabs
        label="Patient record"
        tabs={[
          { value: 'visit', label: 'Visit', content: <TextField label="Diagnosis" /> },
          { value: 'history', label: 'History', content: <p>No earlier visits.</p> },
          { value: 'bills', label: 'Bills', content: <p>Nothing due.</p> },
        ]}
      />
    </GallerySection>
  );
}
