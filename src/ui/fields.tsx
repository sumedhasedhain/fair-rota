import type { ComponentChildren } from 'preact';

interface FieldProps {
  label: ComponentChildren;
  value: string | number | null;
  type?: 'text' | 'number' | 'date' | 'time';
  min?: number;
  max?: number;
  step?: number;
  list?: string;
  placeholder?: string;
  onCommit: (value: string) => void;
}

/** A labelled input that reports its value when the person leaves it or presses Enter. */
export function Field({ label, value, type = 'text', onCommit, ...rest }: FieldProps) {
  return (
    <label class="field">
      {label}
      <input
        type={type}
        value={value ?? ''}
        maxLength={type === 'text' ? 200 : undefined}
        autocomplete="off"
        {...rest}
        onChange={(e) => {
          onCommit(e.currentTarget.value);
        }}
      />
    </label>
  );
}

/** An empty number field means "no limit"; anything else must pass the plan check. */
export const numberOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
/** An empty number field that needs a value fails the plan check with a message. */
export const numberOf = (v: string) => (v.trim() === '' ? NaN : Number(v));

export const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 13)}`;
