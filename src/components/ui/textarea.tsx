import type { TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";
import { Field } from "./field";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function Textarea({
  id,
  label,
  hint,
  error,
  required,
  rows = 3,
  className,
  ...props
}: TextareaProps) {
  const describedBy = error
    ? id
      ? `${id}-error`
      : undefined
    : hint && id
      ? `${id}-hint`
      : undefined;

  const textareaEl = (
    <textarea
      id={id}
      rows={rows}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      className={cn(
        "min-h-[88px] w-full rounded-[var(--radius-input)] border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted/75 transition-[border-color,background-color] duration-[var(--duration-instant)] disabled:cursor-not-allowed disabled:opacity-55",
        error ? "border-danger" : "border-divider hover:border-sage/70 focus:border-sage-deep",
        className,
      )}
      {...props}
    />
  );

  if (label && id) {
    return (
      <Field id={id} label={label} hint={hint} error={error} required={required}>
        {textareaEl}
      </Field>
    );
  }

  return textareaEl;
}
