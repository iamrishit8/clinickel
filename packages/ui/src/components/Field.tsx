import { useI18n } from '@clinickel/i18n/react';
import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { cx } from './cx.ts';
import { ChevronIcon, DangerIcon } from './icons.tsx';

export interface FieldProps {
  label: string;
  hint?: string | undefined;
  /** What is wrong and how to fix it. Its presence marks the control invalid. */
  error?: string | undefined;
}

interface ControlAttributes {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
  className: string;
}

const control =
  'w-full rounded-md border bg-surface px-3 text-ink placeholder:text-muted disabled:cursor-not-allowed disabled:bg-raised disabled:opacity-60 read-only:[&:is(input,textarea)]:bg-raised';

function Field({
  label,
  hint,
  error,
  required,
  children,
}: FieldProps & {
  required: boolean | undefined;
  children: (attributes: ControlAttributes) => ReactNode;
}) {
  const words = useI18n().t.ui;
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {label}
        {required && (
          <span aria-hidden="true" className="font-normal text-muted">
            {' '}
            ({words.required})
          </span>
        )}
      </label>
      {children({
        id,
        'aria-describedby': cx(hint && hintId, error && errorId) || undefined,
        'aria-invalid': error ? true : undefined,
        className: cx(control, error ? 'border-danger' : 'border-border-strong'),
      })}
      {hint && (
        <p id={hintId} className="text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="flex items-center gap-1.5 text-danger">
          <DangerIcon />
          {error}
        </p>
      )}
    </div>
  );
}

export type TextFieldProps = FieldProps & Omit<ComponentPropsWithRef<'input'>, 'id' | 'className'>;

export function TextField({ label, hint, error, ...props }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} required={props.required}>
      {({ className, ...attributes }) => (
        <input
          {...props}
          {...attributes}
          // A file picker draws its own button, which needs room around it.
          className={cx(className, props.type === 'file' ? 'py-2' : 'h-control')}
        />
      )}
    </Field>
  );
}

export type TextAreaProps = FieldProps &
  Omit<ComponentPropsWithRef<'textarea'>, 'id' | 'className'>;

export function TextArea({ label, hint, error, rows = 3, ...props }: TextAreaProps) {
  return (
    <Field label={label} hint={hint} error={error} required={props.required}>
      {({ className, ...attributes }) => (
        <textarea {...props} {...attributes} rows={rows} className={cx(className, 'py-2')} />
      )}
    </Field>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export type SelectFieldProps = FieldProps &
  Omit<ComponentPropsWithRef<'select'>, 'id' | 'className' | 'children' | 'multiple'> & {
    options: readonly SelectOption[];
    /** Shown while nothing is chosen. It cannot be chosen again. */
    placeholder?: string;
  };

/** The device's own list: a wheel on phones and type-to-find on keyboards. */
export function SelectField({
  label,
  hint,
  error,
  options,
  placeholder,
  ...props
}: SelectFieldProps) {
  // An uncontrolled select would otherwise start on the first real option, unchosen by anyone.
  const unchosen =
    placeholder !== undefined && props.value === undefined && props.defaultValue === undefined;
  return (
    <Field label={label} hint={hint} error={error} required={props.required}>
      {({ className, ...attributes }) => (
        <span className="relative flex">
          <select
            {...props}
            {...(unchosen && { defaultValue: '' })}
            {...attributes}
            className={cx(className, 'h-control appearance-none pr-9')}
          >
            {placeholder !== undefined && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted">
            <ChevronIcon />
          </span>
        </span>
      )}
    </Field>
  );
}
