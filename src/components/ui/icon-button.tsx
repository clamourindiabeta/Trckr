"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export type IconButtonVariant = "ghost" | "secondary" | "destructive";

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> {
  "aria-label": string;
  variant?: IconButtonVariant;
  loading?: boolean;
  icon: ReactNode;
}

const VARIANT_CLASSES: Readonly<Record<IconButtonVariant, string>> = {
  ghost: "bg-transparent text-ink hover:bg-sage-soft border border-transparent",
  secondary: "bg-surface text-ink border border-divider hover:bg-surface-raised",
  destructive: "bg-danger-bg text-danger border border-danger/30 hover:bg-danger/15",
};

export function IconButton({
  variant = "ghost",
  loading = false,
  disabled,
  className,
  type = "button",
  icon,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-input)] transition-[background-color,color,opacity,transform] duration-[var(--duration-instant)] ease-[var(--ease-enter)] active:scale-[0.97] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        icon
      )}
    </button>
  );
}
