import { describe, expect, it } from "vitest";
import { readVapidPublicKey } from "@/config/env";
import {
  buildNotificationDedupKey,
  computeEventNextFireAt,
  computeTaskNextFireAt,
  detectBrowserNotificationCapability,
  formatBrowserDeviceLabel,
  getMotivationSlotForTime,
  isReminderItemType,
  isTimeWithinDispatchWindow,
  isTimeWithinQuietHours,
  mapNotificationDbError,
  normalizeNotificationPreferences,
  pickMotivationMessage,
  validateReminderInput,
} from "@/lib/notifications";

describe("notification preferences and quiet hours", () => {
  it("normalizes notification_preferences jsonb safely", () => {
    expect(normalizeNotificationPreferences(null)).toEqual({
      push: false,
      detailed_preview: false,
      habit_reminders: true,
      task_reminders: true,
      tracking_reminders: true,
      stopped_task_alerts: true,
      motivation_enabled: true,
      motivation_frequency: 3,
      motivation_times: ["09:00", "14:30", "20:00"],
    });
    expect(
      normalizeNotificationPreferences({
        push: true,
        detailed_preview: true,
        habit_reminders: false,
        task_reminders: true,
        tracking_reminders: false,
        stopped_task_alerts: true,
        motivation_enabled: true,
        motivation_frequency: 2,
        motivation_times: ["08:30", "21:00"],
      }),
    ).toEqual({
      push: true,
      detailed_preview: true,
      habit_reminders: false,
      task_reminders: true,
      tracking_reminders: false,
      stopped_task_alerts: true,
      motivation_enabled: true,
      motivation_frequency: 2,
      motivation_times: ["08:30", "21:00"],
    });
  });

  it("formats browser labels, checks dispatch windows, and rotates motivation prompts", () => {
    expect(
      formatBrowserDeviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36"),
    ).toBe("Chrome on Windows");
    expect(
      formatBrowserDeviceLabel("Mozilla/5.0 (Windows NT 10.0) Edg/131.0"),
    ).toBe("Edge on Windows");
    expect(
      formatBrowserDeviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605.1.15 Version/18.0 Safari/604.1"),
    ).toBe("Safari on iPhone");

    expect(isTimeWithinDispatchWindow("09:10", "09:00", 15)).toBe(true);
    expect(isTimeWithinDispatchWindow("09:20", "09:00", 15)).toBe(false);
    expect(isTimeWithinDispatchWindow("23:55", "00:05", 15)).toBe(true);

    expect(getMotivationSlotForTime("09:00")).toBe("morning");
    expect(getMotivationSlotForTime("14:30")).toBe("afternoon");
    expect(getMotivationSlotForTime("20:00")).toBe("evening");
    expect(pickMotivationMessage("morning", 0).title.length).toBeGreaterThan(0);
  });

  it("handles daytime, overnight, equal, and missing quiet hours matching SQL", () => {
    // Same-day range: 09:00..17:00
    expect(isTimeWithinQuietHours("09:00", "09:00", "17:00")).toBe(true);
    expect(isTimeWithinQuietHours("16:59", "09:00", "17:00")).toBe(true);
    expect(isTimeWithinQuietHours("17:00", "09:00", "17:00")).toBe(false);
    expect(isTimeWithinQuietHours("08:59", "09:00", "17:00")).toBe(false);

    // Overnight range: 22:00..07:00
    expect(isTimeWithinQuietHours("23:30", "22:00", "07:00")).toBe(true);
    expect(isTimeWithinQuietHours("06:59", "22:00", "07:00")).toBe(true);
    expect(isTimeWithinQuietHours("07:00", "22:00", "07:00")).toBe(false);
    expect(isTimeWithinQuietHours("12:00", "22:00", "07:00")).toBe(false);

    // Equal or missing bounds disable quiet hours
    expect(isTimeWithinQuietHours("12:00", "08:00", "08:00")).toBe(false);
    expect(isTimeWithinQuietHours("12:00", null, "07:00")).toBe(false);
  });

  it("reads only the public VAPID key and ignores any private key", () => {
    expect(readVapidPublicKey({})).toBeNull();
    expect(readVapidPublicKey({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: "  pub-key  " })).toBe("pub-key");
    expect(readVapidPublicKey({ VAPID_PRIVATE_KEY: "secret" })).toBeNull();
  });
});

describe("reminder scheduling, dedup keys, and validation", () => {
  it("computes timezone-accurate task next_fire_at with 09:00 untimed default", () => {
    // 2026-12-29 09:00 IST (+05:30) == 03:30 UTC; minus 60m offset == 02:30 UTC
    expect(
      computeTaskNextFireAt({
        dueDate: "2026-12-29",
        startTime: null,
        offsetMinutes: 60,
        timeZone: "Asia/Kolkata",
      }),
    ).toBe("2026-12-29T02:30:00.000Z");

    // Timed task at 14:00 UTC with 0 offset
    expect(
      computeTaskNextFireAt({
        dueDate: "2026-12-29",
        startTime: "14:00",
        offsetMinutes: 0,
        timeZone: "UTC",
      }),
    ).toBe("2026-12-29T14:00:00.000Z");

    // Invalid date returns null
    expect(
      computeTaskNextFireAt({
        dueDate: "2026-02-30",
        startTime: "10:00",
      }),
    ).toBeNull();
  });

  it("computes event reminder next_fire_at from starts_at and offset", () => {
    expect(computeEventNextFireAt("2028-02-29T16:00:00.000Z", 60)).toBe(
      "2028-02-29T15:00:00.000Z",
    );
    expect(computeEventNextFireAt("2028-02-29T16:00:00.000Z", 0)).toBe(
      "2028-02-29T16:00:00.000Z",
    );
    expect(computeEventNextFireAt("not-a-date", 30)).toBeNull();
  });

  it("builds deterministic dedup keys matching claim_due_reminders()", () => {
    expect(
      buildNotificationDedupKey("rem-1", "2026-12-29T09:00:00.000Z"),
    ).toBe("rem-1:2026-12-29T09:00:00.000Z");
  });

  it("validates habit and task reminder payloads strictly", () => {
    const validUuid = "550e8400-e29b-41d4-a716-446655440000";
    expect(isReminderItemType("habit")).toBe(true);
    expect(isReminderItemType("alarm")).toBe(false);

    // Habit reminder leaves next_fire_at null for DB trigger
    const habitRes = validateReminderInput({
      item_type: "habit",
      item_id: validUuid,
      local_time: "07:30",
    });
    expect(habitRes.error).toBeNull();
    expect(habitRes.payload?.next_fire_at).toBeNull();
    expect(habitRes.payload?.local_time).toBe("07:30");

    // Habit reminder without local_time fails
    expect(
      validateReminderInput({
        item_type: "habit",
        item_id: validUuid,
        local_time: "",
      }).error,
    ).toBeTruthy();

    // Task reminder requires next_fire_at
    expect(
      validateReminderInput({
        item_type: "todo",
        item_id: validUuid,
        next_fire_at: null,
      }).error,
    ).toBeTruthy();

    const todoRes = validateReminderInput({
      item_type: "todo",
      item_id: validUuid,
      offset_minutes: 60,
      next_fire_at: "2026-12-29T08:00:00Z",
    });
    expect(todoRes.error).toBeNull();
    expect(todoRes.payload?.next_fire_at).toBe("2026-12-29T08:00:00.000Z");
  });
});

describe("browser capability and error mapping", () => {
  it("reports unsupported, denied, default, and granted states cleanly", () => {
    expect(detectBrowserNotificationCapability({}).supported).toBe(false);
    expect(detectBrowserNotificationCapability({}).permission).toBe("unsupported");

    expect(
      detectBrowserNotificationCapability({
        Notification: { permission: "denied" },
        navigator: { serviceWorker: {} },
        PushManager: {},
      }),
    ).toMatchObject({ supported: true, permission: "denied", isStandalonePwa: false });

    expect(
      detectBrowserNotificationCapability({
        Notification: { permission: "granted" },
        navigator: { serviceWorker: {}, standalone: true },
        PushManager: {},
      }),
    ).toMatchObject({ supported: true, permission: "granted", isStandalonePwa: true });

    // Missing PushManager marks Web Push unsupported even if Notification exists
    expect(
      detectBrowserNotificationCapability({
        Notification: { permission: "default" },
        navigator: { serviceWorker: {} },
      }),
    ).toMatchObject({ supported: false, permission: "default" });
  });

  it("maps notification DB errors safely", () => {
    expect(mapNotificationDbError("Failed to fetch")).toMatch(/no connection/i);
    expect(mapNotificationDbError("duplicate key")).toMatch(/already scheduled/i);
    expect(mapNotificationDbError("row-level security")).toMatch(/do not have permission/i);
  });
});
