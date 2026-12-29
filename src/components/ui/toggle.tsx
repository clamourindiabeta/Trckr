"use client";

import { cn } from "@/lib/utils/cn";

export interface ToggleProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export function Toggle({
  id,
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className,
}: ToggleProps) {
  return (
    <div
      className={cn(
        "flex min-h-[44px] items-center justify-between gap-4 py-1",
        disabled && "opacity-55",
        className,
      )}
    >
      <label
        htmlFor={id}
        className={cn(
          "flex flex-col gap-0.5",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
      >
        <span className="text-sm font-medium text-ink">{label}</span>
        {description ? (
          <span className="text-xs text-muted">{description}</span>
        ) : null}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full border transition-colors duration-[var(--duration-quick)] ease-[var(--ease-enter)] cursor-pointer disabled:cursor-not-allowed",
          checked
            ? "border-transparent bg-btn-primary-bg"
            : "border-divider bg-surface-raised",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "inline-block h-5 w-5 rounded-full bg-surface transition-transform duration-[var(--duration-quick)] ease-[var(--ease-enter)]",
            checked ? "translate-x-[24px]" : "translate-x-[3px]",
          )}
        />
      </button>
    </div>
  );
}
