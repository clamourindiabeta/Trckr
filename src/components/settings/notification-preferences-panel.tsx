"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import {
  disableDeviceSubscriptionAction,
  listConnectedDevicesAction,
  registerDeviceAction,
  removeDeviceSubscriptionAction,
} from "@/lib/data/push-actions";
import {
  checkNotificationPermission,
  detectBrowserNotificationCapability,
  getCurrentBrowserPushEndpoint,
  isNativeNotificationPlatform,
  requestNotificationPermission,
  sendTestNotification,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
  type NotificationPermissionStatus,
} from "@/lib/notifications";
import { cn } from "@/lib/utils/cn";
import type {
  BrowserNotificationCapability,
  ConnectedDeviceSummary,
} from "@/types/notification";

export interface NotificationPreferencesPanelProps {
  vapidPublicKey: string | null;
  pushEnabled: boolean;
  onPushChange: (enabled: boolean) => void;
  habitReminders: boolean;
  onHabitRemindersChange: (enabled: boolean) => void;
  taskReminders: boolean;
  onTaskRemindersChange: (enabled: boolean) => void;
  trackingReminders: boolean;
  onTrackingRemindersChange: (enabled: boolean) => void;
  stoppedTaskAlerts: boolean;
  onStoppedTaskAlertsChange: (enabled: boolean) => void;
  motivationEnabled: boolean;
  onMotivationEnabledChange: (enabled: boolean) => void;
  motivationFrequency: 2 | 3;
  onMotivationFrequencyChange: (freq: 2 | 3) => void;
  motivationTimes: string[];
  onMotivationTimesChange: (times: string[]) => void;
  detailedPreview: boolean;
  onDetailedPreviewChange: (enabled: boolean) => void;
  quietStart: string;
  onQuietStartChange: (value: string) => void;
  quietEnd: string;
  onQuietEndChange: (value: string) => void;
  quietStartError?: string;
  quietEndError?: string;
  disabled?: boolean;
}

const SERVER_CAPABILITY: BrowserNotificationCapability = {
  supported: false,
  hasNotificationApi: false,
  hasServiceWorker: false,
  hasPushManager: false,
  permission: "unsupported",
  isStandalonePwa: false,
};

let cachedClientCapability: BrowserNotificationCapability | null = null;

function subscribeNoop() {
  return () => {};
}

function getClientCapability(): BrowserNotificationCapability {
  if (cachedClientCapability === null) {
    cachedClientCapability = detectBrowserNotificationCapability();
  }
  return cachedClientCapability;
}

function getServerCapability(): BrowserNotificationCapability {
  return SERVER_CAPABILITY;
}

function getClientIsNative(): boolean {
  return isNativeNotificationPlatform();
}

function getServerIsNative(): boolean {
  return false;
}

const SLOT_LABELS = ["Morning", "Afternoon", "Evening"] as const;

export function NotificationPreferencesPanel({
  vapidPublicKey,
  pushEnabled,
  onPushChange,
  habitReminders,
  onHabitRemindersChange,
  taskReminders,
  onTaskRemindersChange,
  trackingReminders,
  onTrackingRemindersChange,
  stoppedTaskAlerts,
  onStoppedTaskAlertsChange,
  motivationEnabled,
  onMotivationEnabledChange,
  motivationFrequency,
  onMotivationFrequencyChange,
  motivationTimes,
  onMotivationTimesChange,
  detailedPreview,
  onDetailedPreviewChange,
  quietStart,
  onQuietStartChange,
  quietEnd,
  onQuietEndChange,
  quietStartError,
  quietEndError,
  disabled,
}: NotificationPreferencesPanelProps) {
  const [permissionOverride, setPermissionOverride] = useState<
    BrowserNotificationCapability["permission"] | null
  >(null);
  const [nativePermStatus, setNativePermStatus] =
    useState<NotificationPermissionStatus>("prompt");
  const isNativeApp = useSyncExternalStore(
    subscribeNoop,
    getClientIsNative,
    getServerIsNative,
  );
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [devices, setDevices] = useState<ConnectedDeviceSummary[]>([]);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);
  const [subBusy, setSubBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [subNotice, setSubNotice] = useState<string | null>(null);
  const [subSuccess, setSubSuccess] = useState<string | null>(null);

  const isSubscribed = Boolean(currentEndpoint);

  // Never prompts for permission on page load (spec §11.5); reads capability only.
  const baseCapability = useSyncExternalStore(
    subscribeNoop,
    getClientCapability,
    getServerCapability,
  );
  const rawWebPerm = permissionOverride ?? baseCapability.permission;
  const effectivePermission: NotificationPermissionStatus | "unsupported" = isNativeApp
    ? nativePermStatus
    : rawWebPerm === "default"
      ? "prompt"
      : rawWebPerm;
  const connected = isNativeApp
    ? nativePermStatus === "granted"
    : isSubscribed && effectivePermission === "granted";

  const refreshDevices = useCallback(async () => {
    const res = await listConnectedDevicesAction();
    if (res.ok) setDevices(res.devices);
  }, []);

  useEffect(() => {
    let active = true;
    const syncNativeStatus = () => {
      if (isNativeApp) {
        void checkNotificationPermission().then((st) => {
          if (active) setNativePermStatus(st);
        });
      }
    };
    const initTimer = window.setTimeout(syncNativeStatus, 0);
    const onVisible = () => {
      if (document.visibilityState === "visible" && isNativeApp) {
        syncNativeStatus();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    if (!isNativeApp) {
      void getCurrentBrowserPushEndpoint().then((endpoint) => {
        if (active) setCurrentEndpoint(endpoint);
      });
      void listConnectedDevicesAction().then((res) => {
        if (active && res.ok) setDevices(res.devices);
      });
    }
    return () => {
      active = false;
      window.clearTimeout(initTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isNativeApp]);

  const handleEnableDevice = async () => {
    if (subBusy) return;
    setSubNotice(null);
    setSubSuccess(null);
    setSubBusy(true);
    try {
      if (isNativeNotificationPlatform()) {
        const perm = await requestNotificationPermission();
        setNativePermStatus(perm);
        if (perm === "granted") {
          onPushChange(true);
          setSubSuccess("Native notifications enabled for Aura.");
        } else if (perm === "denied") {
          setSubNotice(
            "Enable in Phone Settings → Apps → Aura → Permissions → Notifications.",
          );
        }
        return;
      }

      const subResult = await subscribeBrowserToPush(vapidPublicKey);
      if (!subResult.ok) {
        if (subResult.reason === "denied") {
          setPermissionOverride("denied");
        }
        setSubNotice(subResult.error);
        return;
      }

      const saveResult = await registerDeviceAction(subResult.subscription);
      if (!saveResult.ok) {
        setSubNotice(saveResult.error);
        return;
      }

      setPermissionOverride("granted");
      setCurrentEndpoint(subResult.subscription.endpoint);
      onPushChange(true);
      await refreshDevices();
      setSubSuccess(
        `Reminders turned on for ${subResult.subscription.device_label ?? "this device"}.`,
      );
    } catch (err) {
      console.error("Push subscribe error:", err);
      setSubNotice(
        "Please ensure notifications are allowed in your browser settings.",
      );
    } finally {
      setSubBusy(false);
    }
  };

  const handleDisableDevice = async () => {
    if (subBusy) return;
    setSubNotice(null);
    setSubSuccess(null);
    setSubBusy(true);
    try {
      const endpoint = await unsubscribeBrowserFromPush();
      if (endpoint) {
        const res = await disableDeviceSubscriptionAction(endpoint);
        if (!res.ok) {
          setSubNotice(res.error);
          return;
        }
      }
      setCurrentEndpoint(null);
      await refreshDevices();
      setSubSuccess("Push alerts turned off for this browser.");
    } finally {
      setSubBusy(false);
    }
  };

  const handleRemoveDevice = async (device: ConnectedDeviceSummary) => {
    if (removingDeviceId) return;
    setRemovingDeviceId(device.id);
    setSubNotice(null);
    setSubSuccess(null);
    try {
      const res = await removeDeviceSubscriptionAction(device.id);
      if (!res.ok) {
        setSubNotice(res.error);
        return;
      }
      if (device.endpoint === currentEndpoint) {
        await unsubscribeBrowserFromPush();
        setCurrentEndpoint(null);
      }
      setDevices((prev) => prev.filter((d) => d.id !== device.id));
      setSubSuccess(`Removed "${device.device_label}".`);
    } finally {
      setRemovingDeviceId(null);
    }
  };

  const handleSendTestPush = async () => {
    setTestBusy(true);
    setSubNotice(null);
    setSubSuccess(null);
    try {
      if (isNativeNotificationPlatform()) {
        const nativeRes = await sendTestNotification();
        if (!nativeRes.ok) {
          setSubNotice(nativeRes.error);
        } else {
          setSubSuccess("Test notification scheduled — check your notification shade.");
        }
        return;
      }

      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Aura test reminder",
          body: "Your background reminders are active across all connected browsers.",
          url: "/dashboard",
          tag: "aura-test",
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        sent?: number;
        expired?: number;
      };
      if (!res.ok) {
        setSubNotice(`HTTP ${res.status}: ${json.error || "Could not send test push."}`);
      } else {
        const expiredNote =
          json.expired && json.expired > 0
            ? ` (${json.expired} expired removed)`
            : "";
        setSubSuccess(
          `Test notification sent to ${json.sent ?? 1} ${json.sent === 1 ? "device" : "devices"}${expiredNote}.`,
        );
        if (json.expired && json.expired > 0) {
          await refreshDevices();
        }
      }
    } catch {
      setSubNotice("Please check your connection and try again.");
    } finally {
      setTestBusy(false);
    }
  };

  const handleFrequencyChange = (nextFreq: 2 | 3) => {
    onMotivationFrequencyChange(nextFreq);
    if (nextFreq === 2) {
      onMotivationTimesChange([
        motivationTimes[0] ?? "09:00",
        motivationTimes[2] ?? motivationTimes[1] ?? "20:00",
      ]);
    } else {
      onMotivationTimesChange([
        motivationTimes[0] ?? "09:00",
        motivationTimes[1] === "20:00" ? "14:30" : (motivationTimes[1] ?? "14:30"),
        motivationTimes[2] ?? "20:00",
      ]);
    }
  };

  const updateMotivationTime = (idx: number, val: string) => {
    const next = [...motivationTimes];
    next[idx] = val;
    onMotivationTimesChange(next);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Top Status Banner (quiet-luxury Light-mode) */}
      <div
        className={cn(
          "flex flex-col gap-4 rounded-2xl border p-5 transition-colors",
          connected
            ? "border-[#CFE2D5] bg-gradient-to-br from-[#F2F8F4] via-[#F7FBF8] to-white"
            : "border-[var(--divider)]/80 bg-[var(--paper)]/75",
        )}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                connected
                  ? "bg-[var(--accent-primary)] text-white shadow-xs"
                  : "bg-[var(--divider)]/60 text-muted",
              )}
            >
              ✦
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-ink">
                  {isNativeApp
                    ? connected
                      ? "App notifications are enabled"
                      : "App notifications are not enabled"
                    : connected
                      ? "Push notifications are active and connected"
                      : effectivePermission === "denied"
                        ? "Notifications are blocked in your browser"
                        : !baseCapability.supported
                          ? "Push notifications unavailable on this browser"
                          : effectivePermission === "granted"
                            ? "Ready to connect this device"
                            : "Turn on gentle background reminders"}
                </p>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[10px] font-semibold",
                    effectivePermission === "granted"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80"
                      : effectivePermission === "denied"
                        ? "bg-danger-bg text-danger ring-1 ring-danger/25"
                        : "bg-divider/55 text-muted",
                  )}
                >
                  {isNativeApp
                    ? effectivePermission === "granted"
                      ? "Allowed"
                      : "Not enabled"
                    : effectivePermission === "granted"
                      ? "Allowed"
                      : effectivePermission === "denied"
                        ? "Not allowed"
                        : "Ask every time"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {isNativeApp
                  ? connected
                    ? "Reminders are delivered directly by the Aura Android app."
                    : effectivePermission === "denied"
                      ? "Enable in Phone Settings → Apps → Aura → Permissions → Notifications."
                      : "Allow Aura to send native reminders directly to your notification shade."
                  : connected
                    ? "Receiving morning briefings, habit reminders, and reflection alerts."
                    : effectivePermission === "denied"
                      ? "Allow notifications for this site in your browser settings to re-enable alerts."
                      : !baseCapability.supported
                        ? "On iPhone or iPad (iOS 16.4+), add Aura to your Home Screen first."
                        : !vapidPublicKey
                          ? "Set NEXT_PUBLIC_VAPID_PUBLIC_KEY on the server to enable device registration."
                          : "Get morning briefings, habit nudges, and evening reflections even when the tab is closed."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {isNativeApp ? (
              effectivePermission !== "granted" ? (
                <button
                  type="button"
                  disabled={disabled || subBusy}
                  onClick={() => void handleEnableDevice()}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 disabled:opacity-50 cursor-pointer"
                >
                  {subBusy ? "Requesting…" : "Enable app notifications"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={disabled || testBusy}
                  onClick={() => void handleSendTestPush()}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-full border border-[var(--divider)] bg-white px-4 text-xs font-semibold text-ink transition hover:border-[var(--accent-primary)] disabled:opacity-55 cursor-pointer"
                >
                  {testBusy ? "Sending…" : "Test notification"}
                </button>
              )
            ) : (
              <>
                {baseCapability.supported && effectivePermission !== "denied" ? (
                  connected ? (
                    <button
                      type="button"
                      disabled={disabled || subBusy}
                      onClick={() => void handleDisableDevice()}
                      className="inline-flex min-h-[38px] items-center justify-center rounded-full border border-[var(--divider)] bg-white px-4 text-xs font-semibold text-ink transition hover:border-[var(--accent-primary)] disabled:opacity-55 cursor-pointer"
                    >
                      {subBusy ? "Updating…" : "Disable reminders"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={disabled || subBusy || !vapidPublicKey}
                      onClick={() => void handleEnableDevice()}
                      className="inline-flex min-h-[38px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 disabled:opacity-50 cursor-pointer"
                    >
                      {subBusy ? "Connecting…" : "Turn on reminders"}
                    </button>
                  )
                ) : null}

                {effectivePermission === "granted" ? (
                  <button
                    type="button"
                    disabled={disabled || testBusy}
                    onClick={() => void handleSendTestPush()}
                    className="inline-flex min-h-[38px] items-center justify-center rounded-full border border-[var(--divider)] bg-white px-4 text-xs font-semibold text-ink transition hover:border-[var(--accent-primary)] disabled:opacity-55 cursor-pointer"
                  >
                    {testBusy ? "Sending…" : "Test notification"}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>

        {/* Calm notice instead of harsh red AbortError */}
        {subNotice ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#E6D6B8] bg-[#FCF7EC] px-3.5 py-2.5 text-xs font-medium text-[#6C5425]"
          >
            <span aria-hidden="true">i</span>
            <span>{subNotice}</span>
          </div>
        ) : null}

        {subSuccess ? (
          <p role="status" className="text-xs font-medium text-[var(--accent-primary)]">
            {subSuccess}
          </p>
        ) : null}
      </div>

      {/* Connected Devices Card */}
      {isNativeApp ? (
        connected ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--divider)]/75 bg-white/85 px-5 py-4 shadow-[0_2px_12px_rgba(23,32,28,0.03)]">
            <div className="flex min-w-0 items-center gap-2.5 text-xs">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
              <span className="truncate font-semibold text-ink">
                This Android device (Native App)
              </span>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
              Connected
            </span>
          </div>
        ) : null
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--divider)]/75 bg-white/85 p-5 shadow-[0_2px_12px_rgba(23,32,28,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">Connected devices</h3>
              <p className="text-[11px] text-muted">
                Works across Chrome, Edge, Firefox, and Safari/iOS Home Screen PWA.
              </p>
            </div>
            <span className="rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-[11px] font-semibold text-ink tabular-nums">
              {devices.length}
            </span>
          </div>

          {devices.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--divider)]/80 bg-[var(--paper)]/55 px-3.5 py-4 text-center text-xs text-muted">
              No devices subscribed yet. Tap &ldquo;Turn on reminders&rdquo; above to connect this browser.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--divider)]/55">
              {devices.map((device) => {
                const isThisDevice = Boolean(currentEndpoint && device.endpoint === currentEndpoint);
                return (
                  <li
                    key={device.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
                      <span className="truncate font-medium text-ink">
                        {device.device_label}
                      </span>
                      {isThisDevice ? (
                        <span className="rounded-full bg-[var(--accent-primary)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                          This device
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(removingDeviceId)}
                      onClick={() => void handleRemoveDevice(device)}
                      className="rounded-full px-2.5 py-1 text-[11px] font-medium text-muted transition hover:bg-[var(--paper)] hover:text-danger cursor-pointer disabled:opacity-50"
                    >
                      {removingDeviceId === device.id ? "Removing…" : "Remove"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Category Toggles Card */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--divider)]/75 bg-white/85 p-5 shadow-[0_2px_12px_rgba(23,32,28,0.03)]">
        <Toggle
          id="settings-push-enabled"
          label="Push notifications preference"
          description="Save whether push delivery is enabled for your account."
          checked={pushEnabled}
          onChange={onPushChange}
          disabled={disabled}
        />

        <Toggle
          id="settings-habit-reminders"
          label="Habit reminders"
          description="Allow scheduled reminders for active habits."
          checked={habitReminders}
          onChange={onHabitRemindersChange}
          disabled={disabled}
        />

        <Toggle
          id="settings-task-reminders"
          label="Task reminders"
          description="Allow scheduled reminders for due tasks."
          checked={taskReminders}
          onChange={onTaskRemindersChange}
          disabled={disabled}
        />

        <Toggle
          id="settings-tracking-reminders"
          label="Tracking & Finance check-ins"
          description="Evening nudge to log daily expenses, water garden, or update progress."
          checked={trackingReminders}
          onChange={onTrackingRemindersChange}
          disabled={disabled}
        />

        <Toggle
          id="settings-stopped-task-alerts"
          label="Stopped / overdue task alerts"
          description="Push alert when an active task is missed or left incomplete past its due date."
          checked={stoppedTaskAlerts}
          onChange={onStoppedTaskAlertsChange}
          disabled={disabled}
        />
      </div>

      {/* Daily Motivation Card */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--divider)]/75 bg-white/85 p-5 shadow-[0_2px_12px_rgba(23,32,28,0.03)]">
        <Toggle
          id="settings-motivation-enabled"
          label="Daily motivation (2–3×/day)"
          description="Crisp, non-cheesy focus prompts matched to morning, afternoon, and evening."
          checked={motivationEnabled}
          onChange={(next) => {
            onMotivationEnabledChange(next);
            if (next && !connected && !subBusy) {
              // Automatically request browser permission & register /sw.js Web Push subscription.
              void handleEnableDevice();
            }
          }}
          disabled={disabled}
        />

        {motivationEnabled ? (
          <div className="flex flex-col gap-3 border-t border-[var(--divider)]/55 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">Frequency</span>
              <div
                role="group"
                aria-label="Daily motivation frequency"
                className="inline-flex rounded-full bg-[var(--paper)] p-0.5 border border-[var(--divider)]/70"
              >
                {([2, 3] as const).map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    aria-pressed={motivationFrequency === freq}
                    onClick={() => handleFrequencyChange(freq)}
                    className={cn(
                      "rounded-full px-3.5 py-1 text-xs font-semibold transition cursor-pointer",
                      motivationFrequency === freq
                        ? "bg-[var(--accent-primary)] text-white shadow-xs"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {freq}/day
                  </button>
                ))}
              </div>
            </div>

            <div
              className={cn(
                "grid gap-3",
                motivationFrequency === 2 ? "tablet:grid-cols-2" : "tablet:grid-cols-3",
              )}
            >
              {Array.from({ length: motivationFrequency }).map((_, idx) => {
                const label =
                  motivationFrequency === 2
                    ? idx === 0
                      ? "Morning"
                      : "Evening"
                    : SLOT_LABELS[idx] ?? `Slot ${idx + 1}`;
                return (
                  <Input
                    key={label}
                    id={`settings-motivation-time-${idx}`}
                    type="time"
                    label={label}
                    value={motivationTimes[idx] ?? (idx === 0 ? "09:00" : idx === 1 ? "14:30" : "20:00")}
                    onChange={(e) => {
                      updateMotivationTime(idx, e.target.value);
                      if (!connected && !subBusy) {
                        void handleEnableDevice();
                      }
                    }}
                    disabled={disabled}
                  />
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-muted">
                {connected
                  ? "Subscribed on this device — delivers even with the tab closed."
                  : "Allow notifications to receive alerts when Aura is closed."}
              </p>
              <button
                type="button"
                disabled={testBusy || subBusy || disabled}
                onClick={async () => {
                  if (!connected && !isNativeApp) {
                    await handleEnableDevice();
                  }
                  await handleSendTestPush();
                }}
                className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border border-[var(--divider)] bg-surface px-3.5 text-xs font-semibold text-ink transition hover:bg-[var(--paper)] disabled:opacity-50 cursor-pointer"
              >
                {testBusy ? "Sending…" : "Send Test Notification"}
              </button>
            </div>
            {subNotice ? (
              <p className="text-[11px] font-medium text-danger">{subNotice}</p>
            ) : null}
            {subSuccess ? (
              <p className="text-[11px] font-medium text-success">{subSuccess}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Privacy & Quiet Hours Card */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--divider)]/75 bg-white/85 p-5 shadow-[0_2px_12px_rgba(23,32,28,0.03)]">
        <Toggle
          id="settings-detailed-preview"
          label="Show detailed reminder previews"
          description="When off, lock screen reminders stay private and show generic text."
          checked={detailedPreview}
          onChange={onDetailedPreviewChange}
          disabled={disabled}
        />

        <div className="grid gap-4 border-t border-[var(--divider)]/55 pt-4 tablet:grid-cols-2">
          <Input
            id="settings-quiet-start"
            type="time"
            label="Quiet hours start"
            value={quietStart}
            onChange={(e) => onQuietStartChange(e.target.value)}
            error={quietStartError}
            disabled={disabled}
          />
          <Input
            id="settings-quiet-end"
            type="time"
            label="Quiet hours end"
            value={quietEnd}
            onChange={(e) => onQuietEndChange(e.target.value)}
            error={quietEndError}
            disabled={disabled}
          />
        </div>
      </div>
    </div>
  );
}
