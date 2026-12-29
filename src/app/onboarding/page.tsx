import { redirect } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { getCurrentProfile } from "@/lib/data/profile";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const { userId, profile, error } = await getCurrentProfile();

  if (!userId) {
    redirect("/sign-in");
  }

  if (profile?.onboarded_at) {
    redirect("/dashboard");
  }

  if (error) {
    return (
      <main className="mx-auto flex min-h-[100svh] max-w-md flex-col justify-center px-6 py-12">
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg p-6 text-sm text-danger"
        >
          {error}
        </div>
      </main>
    );
  }

  return <OnboardingWizard initialProfile={profile} />;
}
