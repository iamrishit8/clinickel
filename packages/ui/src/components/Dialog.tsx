import { useI18n } from '@clinickel/i18n/react';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog as Base } from '@base-ui/react/dialog';
import { useState, type ReactElement, type ReactNode } from 'react';
import { Button, type ButtonProps } from './Button.tsx';
import { CloseIcon } from './icons.tsx';

const backdrop = 'fixed inset-0 z-40 bg-scrim/60';
/** A sheet from the bottom on phones, centred on larger screens. */
const sheet =
  'fixed inset-x-0 bottom-0 z-50 flex flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-panel border border-border bg-surface p-4 text-body text-ink shadow-lg sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-panel sm:p-6';
const popup = `${sheet} max-h-[90dvh] sm:max-w-lg`;
/** For work that needs two things side by side. */
const widePopup = `${sheet} max-h-[95dvh] sm:max-w-5xl`;

export interface DialogProps {
  title: string;
  description?: string;
  /** The button that opens it. Focus returns there on close. */
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** As wide as the screen allows, for comparing two things. */
  wide?: boolean;
  children?: ReactNode;
}

/**
 * For a short task over the current screen. A tap outside does not close it, so typed work is
 * never lost by accident: it closes by its close button, Escape, or the task finishing.
 */
export function Dialog({
  title,
  description,
  trigger,
  open,
  onOpenChange,
  wide = false,
  children,
}: DialogProps) {
  const words = useI18n().t.ui;
  return (
    <Base.Root
      disablePointerDismissal
      {...(open !== undefined && { open })}
      {...(onOpenChange && { onOpenChange: (next: boolean) => onOpenChange(next) })}
    >
      {trigger && <Base.Trigger render={trigger} />}
      <Base.Portal>
        <Base.Backdrop className={backdrop} />
        <Base.Popup className={wide ? widePopup : popup}>
          <div className="flex items-center justify-between gap-3">
            <Base.Title className="text-heading">{title}</Base.Title>
            <Base.Close
              render={<Button variant="quiet" className="shrink-0 px-0" />}
              aria-label={words.close}
            >
              <CloseIcon />
            </Base.Close>
          </div>
          {description && <Base.Description className="text-muted">{description}</Base.Description>}
          {children}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

/** A button inside a `Dialog` that closes it. */
export function DialogClose(props: ButtonProps) {
  return <Base.Close render={<Button {...props} />} />;
}

export interface ConfirmDialogProps {
  title: string;
  /** What will happen, in words a tired person cannot misread. */
  description: string;
  /** Names the action ("Cancel appointment"), never just "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  trigger: ReactElement;
  onConfirm: () => void;
}

/** Asks before something that matters. Focus starts on the safe choice. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  trigger,
  onConfirm,
}: ConfirmDialogProps) {
  const words = useI18n().t.ui;
  const [open, setOpen] = useState(false);
  return (
    <AlertDialog.Root open={open} onOpenChange={setOpen}>
      <AlertDialog.Trigger render={trigger} />
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={backdrop} />
        <AlertDialog.Popup className={popup}>
          <AlertDialog.Title className="text-heading">{title}</AlertDialog.Title>
          <AlertDialog.Description>{description}</AlertDialog.Description>
          <div className="flex flex-wrap justify-end gap-3">
            <AlertDialog.Close render={<Button />}>{cancelLabel ?? words.cancel}</AlertDialog.Close>
            <Button
              variant={destructive ? 'danger' : 'primary'}
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
