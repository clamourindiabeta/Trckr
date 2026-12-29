import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { mapAuthQueryMessage } from "@/lib/utils/auth-errors";

interface ForgotPasswordPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ForgotPasswordPage({
  searchParams,
}: ForgotPasswordPageProps) {
  const params = await searchParams;
  const errorParam = typeof params.error === "string" ? params.error : undefined;
  const notice = mapAuthQueryMessage(errorParam);

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your email and we will send you a reset link."
      footer={
        <Link
          href="/sign-in"
          className="font-medium text-sage-deep hover:underline"
        >
          Back to sign in
        </Link>
      }
    >
      <ForgotPasswordForm
        initialError={notice?.tone === "error" ? notice.text : null}
      />
    </AuthShell>
  );
}
