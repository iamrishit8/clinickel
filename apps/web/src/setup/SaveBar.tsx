import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';

export function SaveBar({
  pending,
  error,
  label,
}: {
  pending: boolean;
  error: string | undefined;
  label?: string;
}) {
  const words = useI18n().t.setup;
  return (
    <>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending} className="self-start">
        {label ?? words.save}
      </Button>
    </>
  );
}
