import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { readSupabasePublicEnv } from "@/config/env";
import { createClient } from "@/lib/data/supabase/server";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const envResult = readSupabasePublicEnv();
  let hasSession = false;

  if (envResult.configured) {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase.auth.getUser();
      hasSession = !error && Boolean(data.user);
    } catch {
      hasSession = false;
    }
  }

  if (!hasSession) {
    return (
      <AuthShell
        title="Link expired"
        subtitle="Your password reset link is missing or has expired."
      >
        <div className="flex flex-col gap-4 text-center">
          <p className="text-sm text-muted">
            Request a fresh password reset link to choose a new password.
          </p>
          <Link
            href="/forgot-password"
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-input)] bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
          >
            Request new link
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Enter a new password for your TRCKR account."
    >
      <ResetPasswordForm />
    </AuthShell>
  );
}
