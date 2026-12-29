import type { MotivationFrequency, NotificationPreferences } from "@/types/profile";

/** Exact `reminders.item_type` check values from docs/schema.sql. */
export type ReminderItemType = "todo" | "habit" | "event" | "review" | "custom";

/** Exact `notifications.channel` check values from docs/schema.sql. */
export type NotificationChannel = "in_app" | "push" | "email";

/** Exact `notifications.status` check values from docs/schema.sql. */
export type NotificationStatus = "pending" | "sent" | "failed" | "cancelled";

export type NotificationPermissionState =
  | "default"
  | "granted"
  | "denied"
  | "unsupported";

export interface BrowserNotificationCapability {
  supported: boolean;
  hasNotificationApi: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  permission: NotificationPermissionState;
  isStandalonePwa: boolean;
}

/** Stored inside `profiles.notification_preferences` jsonb (schema.sql). */
export interface ResolvedNotificationPreferences extends NotificationPreferences {
  push: boolean;
  detailed_preview: boolean;
  habit_reminders: boolean;
  task_reminders: boolean;
  tracking_reminders: boolean;
  stopped_task_alerts: boolean;
  motivation_enabled: boolean;
  motivation_frequency: MotivationFrequency;
  motivation_times: string[];
}

export interface ConnectedDeviceSummary {
  id: string;
  device_label: string;
  endpoint: string;
  last_seen_at: string;
  created_at: string;
}

/** Exact columns of `public.reminders` from docs/schema.sql. */
export interface Reminder {
  id: string;
  user_id: string;
  item_type: ReminderItemType;
  item_id: string | null;
  offset_minutes: number;
  local_time: string | null; // "HH:MM:SS" or "HH:MM"
  next_fire_at: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Exact columns of `public.notifications` from docs/schema.sql. */
export interface NotificationRecord {
  id: string;
  user_id: string;
  item_type: string;
  item_id: string | null;
  title: string;
  body: string | null;
  scheduled_at: string;
  sent_at: string | null;
  read_at: string | null;
  channel: NotificationChannel;
  status: NotificationStatus;
  dedup_key: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Exact columns of `public.device_subscriptions` from docs/schema.sql. */
export interface DeviceSubscription {
  id: string;
  user_id: string;
  device_label: string | null;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  enabled: boolean;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

export interface ReminderInput {
  item_type: string;
  item_id: string | null;
  offset_minutes?: number;
  local_time?: string | null;
  next_fire_at?: string | null;
  enabled?: boolean;
}

export const REMINDER_SELECT_COLUMNS = [
  "id",
  "user_id",
  "item_type",
  "item_id",
  "offset_minutes",
  "local_time",
  "next_fire_at",
  "enabled",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");

export const NOTIFICATION_SELECT_COLUMNS = [
  "id",
  "user_id",
  "item_type",
  "item_id",
  "title",
  "body",
  "scheduled_at",
  "sent_at",
  "read_at",
  "channel",
  "status",
  "dedup_key",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");

export const DEVICE_SUBSCRIPTION_SELECT_COLUMNS = [
  "id",
  "user_id",
  "device_label",
  "endpoint",
  "enabled",
  "last_seen_at",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
