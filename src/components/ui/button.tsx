"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";
export type ButtonSize = "md" | "sm";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Readonly<Record<ButtonVariant, string>> = {
  primary:
    "bg-btn-primary-bg text-btn-primary-fg hover:bg-btn-primary-hover active:scale-[0.99] border border-transparent",
  secondary:
    "bg-surface text-ink border border-divider hover:bg-surface-raised active:scale-[0.99]",
  ghost:
    "bg-transparent text-ink border border-transparent hover:bg-sage-soft active:scale-[0.99]",
  destructive:
    "bg-danger-bg text-danger border border-danger/30 hover:bg-danger/15 active:scale-[0.99]",
};

const SIZE_CLASSES: Readonly<Record<ButtonSize, string>> = {
  md: "min-h-[44px] px-5 text-sm font-semibold",
  sm: "min-h-[44px] px-3.5 text-xs font-semibold",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  fullWidth = false,
  disabled,
  className,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[var(--radius-input)] transition-[background-color,color,border-color,opacity,transform] duration-[var(--duration-instant)] ease-[var(--ease-enter)] cursor-pointer select-none disabled:cursor-not-allowed disabled:opacity-55",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth && "w-full",
        className,
      )}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : null}
      <span>{children}</span>
    </button>
  );
}
