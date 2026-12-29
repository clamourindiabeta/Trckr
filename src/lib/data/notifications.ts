import { createClient } from "@/lib/data/supabase/server";
import { mapNotificationDbError } from "@/lib/notifications";
import {
  DEVICE_SUBSCRIPTION_SELECT_COLUMNS,
  NOTIFICATION_SELECT_COLUMNS,
  REMINDER_SELECT_COLUMNS,
  type DeviceSubscription,
  type NotificationRecord,
  type Reminder,
} from "@/types/notification";

export async function listReminders(): Promise<{
  reminders: Reminder[];
  error: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { reminders: [], error: "Please sign in to view reminders." };
  }

  const { data, error } = await supabase
    .from("reminders")
    .select(REMINDER_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    return { reminders: [], error: mapNotificationDbError(error.message) };
  }

  return {
    reminders: (data as unknown as Reminder[]) ?? [],
    error: null,
  };
}

export async function listNotifications(limit = 50): Promise<{
  notifications: NotificationRecord[];
  error: string | null;
}> {
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { notifications: [], error: "Please sign in to view notifications." };
  }

  const { data, error } = await supabase
    .from("notifications")
    .select(NOTIFICATION_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("scheduled_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    return { notifications: [], error: mapNotificationDbError(error.message) };
  }

  return {
    notifications: (data as unknown as NotificationRecord[]) ?? [],
    error: null,
  };
}

export async function countUnreadNotifications(): Promise<number> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return 0;

  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("read_at", null);

  if (error || typeof count !== "number") return 0;
  return count;
}

export async function listDeviceSubscriptions(): Promise<{
  devices: Omit<DeviceSubscription, "p256dh" | "auth_key">[];
  error: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { devices: [], error: "Please sign in to view devices." };
  }

  const { data, error } = await supabase
    .from("device_subscriptions")
    .select(DEVICE_SUBSCRIPTION_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("last_seen_at", { ascending: false });

  if (error) {
    return { devices: [], error: mapNotificationDbError(error.message) };
  }

  return {
    devices:
      (data as unknown as Omit<DeviceSubscription, "p256dh" | "auth_key">[]) ?? [],
    error: null,
  };
}
