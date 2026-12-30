import { useId, type ComponentPropsWithRef } from 'react';

export type CheckboxProps = { label: string } & Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'className'
>;

export function Checkbox({ label, ...props }: CheckboxProps) {
  return (
    <label className="flex min-h-control items-center gap-2 has-disabled:opacity-60">
      <input {...props} type="checkbox" className="size-5 shrink-0" />
      {label}
    </label>
  );
}

export interface RadioGroupProps<T extends string> {
  legend: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  value: T | undefined;
  onChange: (value: T) => void;
}

export function RadioGroup<T extends string>({
  legend,
  options,
  value,
  onChange,
}: RadioGroupProps<T>) {
  const name = useId();
  return (
    <fieldset className="flex flex-wrap items-center gap-x-4">
      <legend className="font-medium">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className="flex min-h-control items-center gap-2 has-disabled:opacity-60"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
            className="size-5 shrink-0"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
