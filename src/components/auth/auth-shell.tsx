import type { ReactNode } from "react";
import { Card } from "@/components/shared/card";

export interface AuthShellProps {
  title: string;
  subtitle: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function AuthShell({ title, subtitle, footer, children }: AuthShellProps) {
  return (
    <main className="mx-auto flex min-h-[100svh] w-full max-w-md flex-col justify-center px-4 py-10 tablet:px-6">
      <div className="mb-6 flex flex-col gap-2 text-center">
        <span className="font-heading text-xl font-semibold tracking-tight text-sage-deep">
          TRCKR
        </span>
        <h1 className="font-heading text-[28px] font-medium leading-tight text-ink">
          {title}
        </h1>
        <p className="mx-auto text-sm text-muted">{subtitle}</p>
      </div>
      <Card elevation="raised" padding="lg">
        {children}
      </Card>
      {footer ? (
        <div className="mt-5 text-center text-sm text-muted">{footer}</div>
      ) : null}
    </main>
  );
}
