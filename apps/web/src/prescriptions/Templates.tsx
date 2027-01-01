/** Keeping today's prescription as a template, and taking templates off. Both need the hub. */
import {
  MAX_TEMPLATE_NAME,
  MAX_TEMPLATES,
  type PrescribingHabits,
  type Prescription,
  type PrescriptionTemplate,
} from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, ConfirmDialog, TextField, useToast } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';

const codeOf = (thrown: unknown) => (thrown instanceof ApiError ? thrown.code : 'internal');

export function Templates({
  current,
  habits,
  onChanged,
}: {
  current: Prescription;
  habits: PrescribingHabits | undefined;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const words = t.prescriptions;
  const send = useRepeatablePost();
  const toast = useToast();
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const templates = habits?.templates ?? [];

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const empty = current.items.length === 0 && !current.advice.trim();
    if (empty || !name.trim()) return setError(words.templateNeeds);
    if (templates.length >= MAX_TEMPLATES) return setError(words.templatesFull(MAX_TEMPLATES));
    setPending(true);
    setError(undefined);
    try {
      await send('/api/prescriptions/templates/save', {
        name: name.trim(),
        prescription: current,
      });
      setName('');
      toast.show({ tone: 'success', title: words.templateSaved });
      onChanged();
    } catch (thrown) {
      const code = codeOf(thrown);
      setError(
        code === 'unreachable'
          ? words.templateNotSaved
          : code === 'conflict'
            ? words.templateTaken
            : t.access.failed,
      );
    } finally {
      setPending(false);
    }
  }

  async function remove({ id }: PrescriptionTemplate) {
    try {
      await send('/api/prescriptions/templates/remove', { templateId: id });
      toast.show({ tone: 'success', title: words.templateRemoved });
    } catch (thrown) {
      const title = codeOf(thrown) === 'unreachable' ? words.templateNotRemoved : t.access.failed;
      toast.show({ tone: 'danger', title });
    }
    onChanged();
  }

  return (
    <details>
      <summary className="min-h-control cursor-pointer content-center underline">
        {words.manage}
      </summary>
      <div className="flex flex-col gap-3 py-2">
        <form noValidate className="flex flex-col items-start gap-2" onSubmit={(e) => void save(e)}>
          <TextField
            label={words.templateName}
            hint={words.templateHint}
            autoComplete="off"
            maxLength={MAX_TEMPLATE_NAME}
            value={name}
            error={error}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />
          <Button type="submit">{words.saveTemplate}</Button>
        </form>
        {templates.length > 0 && (
          <ul aria-label={words.templates} className="flex flex-col gap-2">
            {templates.map((template) => (
              <li key={template.id} className="flex items-center justify-between gap-2">
                <span className="ck-user-text">{template.name}</span>
                <ConfirmDialog
                  title={words.removeTemplateTitle(template.name)}
                  description={words.removeTemplateHelp}
                  confirmLabel={words.remove}
                  destructive
                  trigger={
                    <Button aria-label={words.removeTemplate(template.name)}>{words.remove}</Button>
                  }
                  onConfirm={() => void remove(template)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
