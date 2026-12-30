import { Button as BaseButton } from '@base-ui/react/button';
import type { ComponentPropsWithRef } from 'react';
import { cx } from './cx.ts';

const variants = {
  primary: 'bg-accent text-on-accent border-transparent enabled:hover:bg-accent-hover',
  secondary: 'bg-surface text-ink border-border-strong enabled:hover:bg-raised',
  quiet: 'bg-transparent text-ink border-transparent enabled:hover:bg-raised',
  danger: 'bg-danger-soft text-danger border-danger enabled:hover:underline',
};

export type ButtonVariant = keyof typeof variants;

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  /** The action is running: further presses are ignored, so nothing is submitted twice. */
  pending?: boolean;
}

export function Button({
  variant = 'secondary',
  pending = false,
  disabled = false,
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <BaseButton
      {...props}
      type={type}
      disabled={disabled || pending}
      // A pending button keeps keyboard focus instead of dropping it to the page.
      focusableWhenDisabled={pending}
      aria-busy={pending || undefined}
      className={cx(
        'inline-flex h-control min-w-control items-center justify-center gap-2 rounded-md border px-4 font-medium',
        'disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-wait data-disabled:opacity-50',
        variants[variant],
        className,
      )}
    />
  );
}
