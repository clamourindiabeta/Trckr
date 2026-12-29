import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";
import { Field } from "./field";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function Input({
  id,
  label,
  hint,
  error,
  required,
  className,
  ...props
}: InputProps) {
  const describedBy = error
    ? id
      ? `${id}-error`
      : undefined
    : hint && id
      ? `${id}-hint`
      : undefined;

  const inputEl = (
    <input
      id={id}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      className={cn(
        "min-h-[44px] w-full rounded-[var(--radius-input)] border bg-surface px-3.5 text-sm text-ink placeholder:text-muted/75 transition-[border-color,background-color] duration-[var(--duration-instant)] disabled:cursor-not-allowed disabled:opacity-55",
        error ? "border-danger" : "border-divider hover:border-sage/70 focus:border-sage-deep",
        className,
      )}
      {...props}
    />
  );

  if (label && id) {
    return (
      <Field id={id} label={label} hint={hint} error={error} required={required}>
        {inputEl}
      </Field>
    );
  }

  return inputEl;
}
