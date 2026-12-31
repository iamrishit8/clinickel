import { setLetterheadInput, type LetterheadDetails } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextArea, TextField } from '@clinickel/ui';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Letterhead } from './Letterhead.tsx';
import { SaveBar } from './SaveBar.tsx';
import type { Clinic } from './useClinic.ts';
import { useSave } from './useSave.ts';

/** `undefined` for a file that is not a small PNG or JPEG. */
function readLogo(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const read = setLetterheadInput.shape.logo.safeParse(reader.result);
      resolve(read.success ? (read.data ?? undefined) : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export function LetterheadStep({ clinic, refresh }: { clinic: Clinic; refresh: () => void }) {
  const words = useI18n().t.setup;
  const { pending, error, save, clear } = useSave(refresh);
  const saved = clinic.setup.letterhead;
  const [tagline, setTagline] = useState(saved?.tagline ?? '');
  const [footer, setFooter] = useState(saved?.footer ?? '');
  const [logo, setLogo] = useState(saved?.logo ?? null);
  const [badLogo, setBadLogo] = useState(false);
  const details: LetterheadDetails = { tagline: tagline || null, footer: footer || null, logo };

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    const read = await readLogo(file);
    // So that choosing the same file again is noticed.
    input.value = '';
    setBadLogo(!read);
    if (read) setLogo(read);
    clear();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save('/api/identity/set-letterhead', details);
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <TextField
        label={words.tagline}
        hint={words.taglineHelp}
        maxLength={150}
        value={tagline}
        onChange={(event) => {
          setTagline(event.target.value);
          clear();
        }}
      />
      <TextArea
        label={words.footer}
        hint={words.footerHelp}
        maxLength={300}
        value={footer}
        onChange={(event) => {
          setFooter(event.target.value);
          clear();
        }}
      />
      <TextField
        label={words.logo}
        hint={words.logoHelp}
        error={badLogo ? words.badLogo : undefined}
        type="file"
        accept="image/png,image/jpeg"
        onChange={(event) => void choose(event)}
      />
      {logo && (
        <Button
          className="self-start"
          onClick={() => {
            setLogo(null);
            clear();
          }}
        >
          {words.removeLogo}
        </Button>
      )}
      <h2 className="text-heading">{words.preview}</h2>
      <Letterhead clinic={clinic} details={details} label={words.preview} />
      <SaveBar pending={pending} error={error} label={words.saveLetterhead} />
    </form>
  );
}
