"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface RadioProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  description?: string;
}

export function Radio({
  id,
  label,
  description,
  className,
  ...props
}: RadioProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[var(--radius-input)] px-2 py-2 text-ink select-none transition-colors duration-[var(--duration-instant)] hover:bg-sage-soft/50",
        props.disabled && "cursor-not-allowed opacity-55",
        className,
      )}
    >
      <input
        id={id}
        type="radio"
        className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--btn-primary-bg)] disabled:cursor-not-allowed"
        {...props}
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium leading-snug">{label}</span>
        {description ? (
          <span className="text-xs text-muted">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

export interface RadioGroupProps {
  legend: string;
  error?: string;
  children: ReactNode;
  className?: string;
}

export function RadioGroup({
  legend,
  error,
  children,
  className,
}: RadioGroupProps) {
  return (
    <fieldset className={cn("flex flex-col gap-1", className)}>
      <legend className="mb-1 text-sm font-medium text-ink">{legend}</legend>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
