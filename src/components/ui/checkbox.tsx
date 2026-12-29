"use client";

import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  description?: string;
}

export function Checkbox({
  id,
  label,
  description,
  className,
  ...props
}: CheckboxProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-h-[44px] cursor-pointer items-start gap-3 py-2 text-ink select-none",
        props.disabled && "cursor-not-allowed opacity-55",
        className,
      )}
    >
      <input
        id={id}
        type="checkbox"
        className="peer mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded-[6px] border border-divider accent-[var(--btn-primary-bg)] disabled:cursor-not-allowed"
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
