import { useI18n } from '@clinickel/i18n/react';
import { Toast as Base } from '@base-ui/react/toast';
import { useCallback, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { cx } from './cx.ts';
import { CheckIcon, CloseIcon, DangerIcon, InfoIcon, WarningIcon } from './icons.tsx';

/** Success and notes leave by themselves; trouble stays until someone closes it. */
const tones = {
  success: { Icon: CheckIcon, colour: 'text-ink', surface: 'bg-surface', timeout: 6000 },
  info: { Icon: InfoIcon, colour: 'text-info', surface: 'bg-info-soft', timeout: 6000 },
  warning: { Icon: WarningIcon, colour: 'text-warning', surface: 'bg-warning-soft', timeout: 0 },
  danger: { Icon: DangerIcon, colour: 'text-danger', surface: 'bg-danger-soft', timeout: 0 },
};

export type ToastTone = keyof typeof tones;

export interface ToastOptions {
  tone: ToastTone;
  title: string;
  description?: string;
  action?: { label: string; onSelect: () => void };
}

/** Brief news about something just done. It is never the only record of a problem. */
export function useToast() {
  const { add, close } = Base.useToastManager<{ tone: ToastTone }>();
  const show = useCallback(
    ({ tone, title, description, action }: ToastOptions) => {
      const { timeout } = tones[tone];
      const id: string = add({
        title,
        description,
        timeout,
        priority: timeout === 0 ? 'high' : 'low',
        data: { tone },
        ...(action && {
          actionProps: {
            children: action.label,
            onClick: () => {
              close(id);
              action.onSelect();
            },
          },
        }),
      });
      return id;
    },
    [add, close],
  );
  return { show, close };
}

function Toasts() {
  const words = useI18n().t.ui;
  const { toasts } = Base.useToastManager<{ tone: ToastTone }>();
  return (
    <Base.Portal>
      {/* At the top on phones: a dialog there is a sheet from the bottom, with its buttons. */}
      <Base.Viewport
        aria-label={words.notifications}
        className="fixed inset-x-3 top-3 z-60 flex max-h-[40dvh] flex-col gap-2 overflow-y-auto text-body sm:bottom-3 sm:left-auto sm:top-auto sm:w-96 sm:flex-col-reverse"
      >
        {toasts.map((toast) => {
          const tone = toast.data?.tone ?? 'info';
          const { Icon, colour, surface } = tones[tone];
          return (
            <Base.Root
              key={toast.id}
              toast={toast}
              swipeDirection="right"
              className={cx(
                'shrink-0 rounded-lg border border-border-strong text-ink shadow-lg data-limited:hidden',
                surface,
              )}
            >
              <Base.Content className="flex items-start gap-2 p-3">
                <span className={cx('flex items-center gap-1.5 pt-0.5 font-medium', colour)}>
                  <Icon />
                  {words.tone[tone]}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <Base.Title className="ck-user-text font-medium" />
                  <Base.Description className="ck-user-text" />
                  <Base.Action render={<Button className="mt-2" />} />
                </div>
                <Base.Close
                  render={<Button variant="quiet" className="shrink-0 px-0" />}
                  aria-label={words.close}
                >
                  <CloseIcon />
                </Base.Close>
              </Base.Content>
            </Base.Root>
          );
        })}
      </Base.Viewport>
    </Base.Portal>
  );
}

/** Put one around the whole app. */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <Base.Provider limit={4}>
      {children}
      <Toasts />
    </Base.Provider>
  );
}
