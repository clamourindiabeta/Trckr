import { describe, expect, it } from "vitest";
import {
  INVALID_VAPID_KEY_MESSAGE,
  PRIVATE_REMINDER_TITLE,
  buildPushPayload,
  classifyDeliveryOutcome,
  extractPushSubscriptionKeys,
  getTargetPathForReminder,
  sanitizeNotificationUrl,
  shouldDisableSubscriptionForStatus,
  urlBase64ToUint8Array,
  validateVapidPublicKey,
} from "@/lib/notifications";

describe("VAPID key conversion and subscription extraction", () => {
  it("converts base64url VAPID public keys into Uint8Array and rejects invalid keys", () => {
    // "Hello" in base64url is "SGVsbG8"
    const bytes = urlBase64ToUint8Array("SGVsbG8");
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111]);
    expect(() => urlBase64ToUint8Array("   ")).toThrow();
    expect(() => urlBase64ToUint8Array("bad@key with space")).toThrow(
      INVALID_VAPID_KEY_MESSAGE,
    );
    expect(validateVapidPublicKey("bad@key")).toBe(INVALID_VAPID_KEY_MESSAGE);
    expect(validateVapidPublicKey("SGVsbG8")).toBe(INVALID_VAPID_KEY_MESSAGE);

    // Valid 65-byte uncompressed P-256 public key starting with 0x04
    const fakeKeyBytes = new Uint8Array(65);
    fakeKeyBytes[0] = 4;
    const validBase64Url = Buffer.from(fakeKeyBytes)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(validateVapidPublicKey(validBase64Url)).toBeNull();
  });

  it("extracts valid endpoint, p256dh, and auth_key and rejects incomplete subscriptions", () => {
    const valid = extractPushSubscriptionKeys(
      {
        endpoint: "https://push.example.com/sub/1",
        toJSON: () => ({
          endpoint: "https://push.example.com/sub/1",
          keys: { p256dh: "key-p256", auth: "key-auth" },
        }),
      },
      "Chrome Laptop",
    );
    expect(valid).toEqual({
      endpoint: "https://push.example.com/sub/1",
      p256dh: "key-p256",
      auth_key: "key-auth",
      device_label: "Chrome Laptop",
    });

    const missingKeys = extractPushSubscriptionKeys({
      endpoint: "https://push.example.com/sub/2",
      toJSON: () => ({ endpoint: "https://push.example.com/sub/2", keys: {} }),
    });
    expect(missingKeys).toBeNull();
  });
});

describe("push payload safety and delivery classification", () => {
  it("enforces private-by-default lock screen text when detailedPreview is false", () => {
    const priv = buildPushPayload({
      title: "Secret therapy appointment",
      body: "At 4pm",
      url: "/calendar",
      tag: "rem-1",
      detailedPreview: false,
    });
    expect(priv.title).toBe(PRIVATE_REMINDER_TITLE);
    expect(priv.body).not.toContain("4pm");
    expect(priv.url).toBe("/calendar");

    const detailed = buildPushPayload({
      title: "Read 20 minutes",
      body: "Evening habit",
      url: "/habits",
      tag: "rem-2",
      detailedPreview: true,
    });
    expect(detailed.title).toBe("Read 20 minutes");
    expect(detailed.body).toBe("Evening habit");
    expect(detailed.tag).toBe("rem-2");
  });

  it("sanitizes unsafe notification click URLs and maps item routes", () => {
    expect(sanitizeNotificationUrl("/habits")).toBe("/habits");
    expect(sanitizeNotificationUrl("https://evil.example")).toBe("/dashboard");
    expect(sanitizeNotificationUrl("//evil.example")).toBe("/dashboard");
    expect(sanitizeNotificationUrl("/\\evil")).toBe("/dashboard");
    expect(getTargetPathForReminder("habit")).toBe("/habits");
    expect(getTargetPathForReminder("todo", "abc")).toBe("/tasks/abc/edit");
    expect(getTargetPathForReminder("event")).toBe("/calendar");
    expect(getTargetPathForReminder("review")).toBe("/reviews");
  });

  it("disables subscriptions only on 404/410 and classifies delivery outcomes", () => {
    expect(shouldDisableSubscriptionForStatus(404)).toBe(true);
    expect(shouldDisableSubscriptionForStatus(410)).toBe(true);
    expect(shouldDisableSubscriptionForStatus(500)).toBe(false);
    expect(shouldDisableSubscriptionForStatus(429)).toBe(false);
    expect(shouldDisableSubscriptionForStatus(201)).toBe(false);

    expect(classifyDeliveryOutcome({ sentCount: 1, failedCount: 0 })).toBe("sent");
    expect(classifyDeliveryOutcome({ sentCount: 1, failedCount: 1 })).toBe("sent");
    expect(classifyDeliveryOutcome({ sentCount: 0, failedCount: 2 })).toBe("failed");
  });
});
