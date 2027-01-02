/** One message as the patient sees it, with what can be tapped on it. */
import type { SimMessage } from '@clinickel/contracts';
import { formatDateTime } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, Dialog } from '@clinickel/ui';
import { useState } from 'react';
import { BASE } from './usePhone.ts';

export function Bubble({
  message,
  onTap,
}: {
  message: SimMessage;
  onTap: (choiceId: string) => void;
}) {
  const { t, locale } = useI18n();
  const words = t.patientPhone;
  const mine = message.from === 'patient';
  const [listOpen, setListOpen] = useState(false);
  const url = `${BASE}/file/${message.id}`;
  return (
    <li className={`flex max-w-[85%] flex-col gap-1 ${mine ? 'self-end' : 'self-start'}`}>
      <div
        className={`flex flex-col gap-1 rounded-panel border border-border px-3 py-2 ${
          mine ? 'bg-raised' : 'bg-surface'
        }`}
      >
        <span className="sr-only">{mine ? words.you : words.clinic}</span>
        {message.template && <span className="text-muted">{words.template}</span>}
        {message.file?.image && (
          <img src={url} alt={message.file.name} className="max-h-48 w-auto rounded-md" />
        )}
        {message.file && (
          <a href={url} download={message.file.name} className="ck-user-text underline">
            {words.openFile(message.file.name)}
          </a>
        )}
        {message.text && <p className="ck-user-text whitespace-pre-wrap">{message.text}</p>}
        <span className="self-end text-muted">
          <time dateTime={message.at}>{formatDateTime(locale, new Date(message.at))}</time>
          {mine && ` · ${words.ticks[message.status]}`}
        </span>
      </div>
      {message.listAction ? (
        <Dialog
          title={message.listAction}
          open={listOpen}
          onOpenChange={setListOpen}
          trigger={<Button className="ck-user-text">{message.listAction}</Button>}
        >
          <ul className="flex flex-col gap-2">
            {message.choices.map((choice) => (
              <li key={choice.id} className="flex flex-col">
                <Button
                  onClick={() => {
                    setListOpen(false);
                    onTap(choice.id);
                  }}
                >
                  {choice.title}
                </Button>
                {choice.description && <span className="text-muted">{choice.description}</span>}
              </li>
            ))}
          </ul>
        </Dialog>
      ) : (
        message.choices.map((choice) => (
          <Button key={choice.id} onClick={() => onTap(choice.id)}>
            {choice.title}
          </Button>
        ))
      )}
    </li>
  );
}
