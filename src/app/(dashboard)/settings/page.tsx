import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout";
import { SettingsClient } from "@/components/settings/settings-client";
import { readVapidPublicKey } from "@/config/env";
import { sanitizeContentTopics } from "@/lib/content/recommendations";
import { getCurrentProfile, getSignedAvatarUrl } from "@/lib/data/profile";
import { parseStoredBodyStats } from "@/lib/health/nutrition-planner";
import { parseStoredFolderLocks } from "@/lib/resources/folder-lock";
import { normalizeVoiceSettings } from "@/lib/voice-settings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { userId, email, profile } = await getCurrentProfile();

  if (!userId) {
    redirect("/sign-in");
  }

  if (!profile) {
    redirect("/onboarding");
  }

  const vapidPublicKey = readVapidPublicKey();
  const customColours =
    profile.custom_colours &&
    typeof profile.custom_colours === "object" &&
    !Array.isArray(profile.custom_colours)
      ? (profile.custom_colours as Record<string, unknown>)
      : {};

  const initialBodyStats = parseStoredBodyStats(customColours.nutrition_body_stats);
  const initialContentTopics = sanitizeContentTopics(customColours.content_topics);
  const lockedFolderCount = Object.keys(
    parseStoredFolderLocks(customColours.resource_folder_locks),
  ).length;
  const rawPrivacy =
    customColours.privacy_settings &&
    typeof customColours.privacy_settings === "object" &&
    !Array.isArray(customColours.privacy_settings)
      ? (customColours.privacy_settings as Record<string, unknown>)
      : {};
  const initialAutoLockMinutes = [5, 10, 15, 30].includes(Number(rawPrivacy.autoLockMinutes))
    ? Number(rawPrivacy.autoLockMinutes)
    : 10;
  const initialFaceLockDefault = rawPrivacy.faceLockDefault !== false;
  const initialVoiceSettings = normalizeVoiceSettings(customColours.voice_settings);

  const avatarUrl = await getSignedAvatarUrl(profile.avatar_path);

  return (
    <PageContainer size="wide">
      <SettingsClient
        profile={profile}
        email={email}
        initialAvatarUrl={avatarUrl}
        vapidPublicKey={vapidPublicKey}
        initialBodyStats={initialBodyStats}
        initialContentTopics={initialContentTopics}
        lockedFolderCount={lockedFolderCount}
        initialAutoLockMinutes={initialAutoLockMinutes}
        initialFaceLockDefault={initialFaceLockDefault}
        initialVoiceSettings={initialVoiceSettings}
      />
    </PageContainer>
  );
}
