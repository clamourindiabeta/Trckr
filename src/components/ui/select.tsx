import type { SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";
import { Field } from "./field";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  options?: ReadonlyArray<SelectOption>;
}

export function Select({
  id,
  label,
  hint,
  error,
  required,
  options,
  className,
  children,
  ...props
}: SelectProps) {
  const describedBy = error
    ? id
      ? `${id}-error`
      : undefined
    : hint && id
      ? `${id}-hint`
      : undefined;

  const selectEl = (
    <div className="relative w-full">
      <select
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          "min-h-[44px] w-full appearance-none rounded-[var(--radius-input)] border bg-surface pl-3.5 pr-10 text-sm text-ink transition-[border-color,background-color] duration-[var(--duration-instant)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-55",
          error ? "border-danger" : "border-divider hover:border-sage/70 focus:border-sage-deep",
          className,
        )}
        {...props}
      >
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
      >
        <path
          d="M5 7.5L10 12.5L15 7.5"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );

  if (label && id) {
    return (
      <Field id={id} label={label} hint={hint} error={error} required={required}>
        {selectEl}
      </Field>
    );
  }

  return selectEl;
}
