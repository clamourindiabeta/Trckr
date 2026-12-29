import { redirect } from "next/navigation";
import { TrckrAiChat } from "@/components/ai/trckr-ai-chat";
import { getCurrentProfile } from "@/lib/data/profile";

export const dynamic = "force-dynamic";

export default async function TrckrAiPage() {
  const { userId, profile } = await getCurrentProfile();

  if (!userId) {
    redirect("/sign-in");
  }

  if (!profile) {
    redirect("/onboarding");
  }

  return <TrckrAiChat displayName={profile.display_name} />;
}
