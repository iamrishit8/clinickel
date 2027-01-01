/** Marking an emergency or an elderly patient. Needs the hub; nothing is kept on the device. */
import type { QueueEntry } from '@clinickel/contracts';
import { MAX_REASON, PRIORITIES, type Priority } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { useSave } from '../setup/useSave.ts';

function PriorityForm({ entry, done }: { entry: QueueEntry; done: () => void }) {
  const words = useI18n().t.tokens.priority;
  // Most who open this have an emergency in front of them.
  const [to, setTo] = useState<Priority>(entry.priority === 'none' ? 'emergency' : 'none');
  const [reason, setReason] = useState('');
  const [short, setShort] = useState(false);
  const { pending, error, save } = useSave(done, { quiet: true });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const why = reason.trim();
    setShort(why.length < 3);
    if (why.length < 3) return;
    await save('/api/queue/priority', {
      entryId: entry.id,
      from: entry.priority,
      to,
      reason: why,
    });
  }

  return (
    <form noValidate className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
      <SelectField
        label={words.level}
        value={to}
        onChange={(event) => setTo(event.target.value as Priority)}
        options={PRIORITIES.filter((one) => one !== entry.priority).map((one) => ({
          value: one,
          label: words.levels[one],
        }))}
      />
      <TextField
        label={words.reason}
        hint={words.reasonHelp}
        error={short ? words.reasonShort : undefined}
        required
        autoComplete="off"
        maxLength={MAX_REASON}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          setShort(false);
        }}
      />
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" pending={pending}>
        {words.save}
      </Button>
    </form>
  );
}

export function PriorityDialog({ entry, changed }: { entry: QueueEntry; changed: () => void }) {
  const words = useI18n().t.tokens.priority;
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={words.title(entry.patient.fullName)}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // A refusal may mean the queue has moved on.
        if (!next) changed();
      }}
      trigger={<Button variant="quiet">{words.button}</Button>}
    >
      <PriorityForm
        entry={entry}
        done={() => {
          setOpen(false);
          changed();
        }}
      />
    </Dialog>
  );
}
