"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { StatusIndicator } from "@/components/shared/status-indicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import {
  disableDeviceSubscriptionAction,
  listConnectedDevicesAction,
  registerDeviceAction,
  removeDeviceSubscriptionAction,
} from "@/lib/data/push-actions";
import {
  detectBrowserNotificationCapability,
  getCurrentBrowserPushEndpoint,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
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
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [devices, setDevices] = useState<ConnectedDeviceSummary[]>([]);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);
  const [subBusy, setSubBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [subSuccess, setSubSuccess] = useState<string | null>(null);

  const isSubscribed = Boolean(currentEndpoint);

  // Never prompts for permission on page load (spec §11.5); reads capability only.
  const baseCapability = useSyncExternalStore(
    subscribeNoop,
    getClientCapability,
    getServerCapability,
  );
  const effectivePermission = permissionOverride ?? baseCapability.permission;

  const refreshDevices = useCallback(async () => {
    const res = await listConnectedDevicesAction();
    if (res.ok) setDevices(res.devices);
  }, []);

  useEffect(() => {
    let active = true;
    void getCurrentBrowserPushEndpoint().then((endpoint) => {
      if (active) setCurrentEndpoint(endpoint);
    });
    void listConnectedDevicesAction().then((res) => {
      if (active && res.ok) setDevices(res.devices);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleEnableDevice = async () => {
    if (subBusy) return;
    setSubError(null);
    setSubSuccess(null);
    setSubBusy(true);
    try {
      const subResult = await subscribeBrowserToPush(vapidPublicKey);
      if (!subResult.ok) {
        if (subResult.reason === "denied") {
          setPermissionOverride("denied");
        }
        setSubError(subResult.error);
        return;
      }

      const saveResult = await registerDeviceAction(subResult.subscription);
      if (!saveResult.ok) {
        setSubError(saveResult.error);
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
      setSubError(
        err instanceof Error
          ? err.message
          : "Unexpected error while turning on push notifications.",
      );
    } finally {
      setSubBusy(false);
    }
  };

  const handleDisableDevice = async () => {
    if (subBusy) return;
    setSubError(null);
    setSubSuccess(null);
    setSubBusy(true);
    try {
      const endpoint = await unsubscribeBrowserFromPush();
      if (endpoint) {
        const res = await disableDeviceSubscriptionAction(endpoint);
        if (!res.ok) {
          setSubError(res.error);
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
    setSubError(null);
    setSubSuccess(null);
    try {
      const res = await removeDeviceSubscriptionAction(device.id);
      if (!res.ok) {
        setSubError(res.error);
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
        motivationTimes[2] ?? (motivationTimes[1] === "20:00" ? "20:00" : "20:00"),
      ]);
    }
  };

  const updateMotivationTime = (idx: number, val: string) => {
    const next = [...motivationTimes];
    next[idx] = val;
    onMotivationTimesChange(next);
  };

  const statusTone =
    isSubscribed && effectivePermission === "granted"
      ? "success"
      : effectivePermission === "denied"
        ? "error"
        : "neutral";

  const statusLabel = !baseCapability.supported
    ? "Web Push unavailable on this browser or device"
    : effectivePermission === "denied"
      ? "Notifications blocked in browser settings"
      : isSubscribed && effectivePermission === "granted"
        ? `Push alerts active · ${devices.length} ${devices.length === 1 ? "device" : "devices"} connected`
        : effectivePermission === "granted"
          ? "Permission allowed — device not subscribed yet"
          : "Permission not requested yet";

  return (
    <div className="flex flex-col gap-4">
      {/* Device Registration & Test Push Card */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-input)] border border-divider bg-surface-raised px-4 py-3.5 dark:border-white/12 dark:bg-white/[0.04]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <StatusIndicator tone={statusTone} label={statusLabel} />
            {effectivePermission === "denied" ? (
              <p className="text-xs text-muted">
                To re-enable alerts, allow notifications for this site in your
                browser or device settings.
              </p>
            ) : !baseCapability.supported ? (
              <p className="text-xs text-muted">
                On iPhone or iPad (iOS 16.4+), add TRCKR to your Home Screen first
                to use Web Push.
              </p>
            ) : !vapidPublicKey ? (
              <p className="text-xs text-muted">
                Set <code>NEXT_PUBLIC_VAPID_PUBLIC_KEY</code> in your environment to
                activate device push registration.
              </p>
            ) : null}
          </div>

          {baseCapability.supported && effectivePermission !== "denied" ? (
            isSubscribed ? (
              <Button
                size="sm"
                variant="secondary"
                loading={subBusy}
                disabled={disabled || subBusy}
                onClick={() => void handleDisableDevice()}
              >
                Turn off on this device
              </Button>
            ) : (
              <Button
                size="sm"
                loading={subBusy}
                disabled={disabled || subBusy || !vapidPublicKey}
                onClick={() => void handleEnableDevice()}
              >
                Turn on reminders
              </Button>
            )
          ) : null}
        </div>

        {/* Connected Devices List */}
        {devices.length > 0 ? (
          <div className="flex flex-col gap-1.5 border-t border-divider/60 pt-2.5 dark:border-white/10">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Connected devices ({devices.length})
            </span>
            <ul className="divide-y divide-divider/50 dark:divide-white/10">
              {devices.map((device) => {
                const isThisDevice = Boolean(currentEndpoint && device.endpoint === currentEndpoint);
                return (
                  <li
                    key={device.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
                      <span className="truncate font-medium text-ink">
                        {device.device_label}
                      </span>
                      {isThisDevice ? (
                        <span className="rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-semibold text-sage-deep dark:bg-white/12 dark:text-[#9BD5B8]">
                          This device
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(removingDeviceId)}
                      onClick={() => void handleRemoveDevice(device)}
                      className="rounded-full px-2.5 py-1 text-[11px] font-medium text-muted transition hover:bg-divider/40 hover:text-danger dark:hover:bg-white/10 cursor-pointer disabled:opacity-50"
                    >
                      {removingDeviceId === device.id ? "Removing…" : "Remove"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {subError ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {subError}
          </p>
        ) : null}
        {subSuccess ? (
          <p role="status" className="text-xs font-medium text-success">
            {subSuccess}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider/60 pt-3 dark:border-white/10">
          <p className="text-[11px] text-muted">
            Works across Chrome, Edge, Firefox, and Safari/iOS Home Screen PWA.
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={testBusy}
            disabled={disabled || testBusy}
            onClick={async () => {
              setTestBusy(true);
              setSubError(null);
              setSubSuccess(null);
              try {
                const res = await fetch("/api/push/send", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    title: "TRCKR test reminder",
                    body: "Your background reminders are active across all connected browsers.",
                    url: "/dashboard",
                    tag: "trckr-test",
                  }),
                });
                const json = (await res.json()) as {
                  error?: string;
                  sent?: number;
                  expired?: number;
                };
                if (!res.ok) {
                  setSubError(json.error ?? "Could not send test notification.");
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
                setSubError("No connection right now. Please try again.");
              } finally {
                setTestBusy(false);
              }
            }}
          >
            Send test notification
          </Button>
        </div>
      </div>

      {/* Category Toggles */}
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

      {/* Daily Motivation (2–3x/day) + Editable Times */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-input)] border border-divider/70 bg-paper/50 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
        <Toggle
          id="settings-motivation-enabled"
          label="Daily motivation (2–3×/day)"
          description="Crisp, non-cheesy focus prompts matched to morning, afternoon, and evening."
          checked={motivationEnabled}
          onChange={onMotivationEnabledChange}
          disabled={disabled}
        />

        {motivationEnabled ? (
          <div className="flex flex-col gap-3 border-t border-divider/50 pt-3 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">Frequency</span>
              <div
                role="group"
                aria-label="Daily motivation frequency"
                className="inline-flex rounded-full bg-divider/40 p-0.5 dark:bg-white/[0.06]"
              >
                {([2, 3] as const).map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    aria-pressed={motivationFrequency === freq}
                    onClick={() => handleFrequencyChange(freq)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer",
                      motivationFrequency === freq
                        ? "bg-surface text-ink shadow-xs dark:bg-white/18 dark:text-white"
                        : "text-muted hover:text-ink dark:text-white/65",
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
                    onChange={(e) => updateMotivationTime(idx, e.target.value)}
                    disabled={disabled}
                  />
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <Toggle
        id="settings-detailed-preview"
        label="Show detailed reminder previews"
        description="When off, lock screen reminders stay private and show generic text."
        checked={detailedPreview}
        onChange={onDetailedPreviewChange}
        disabled={disabled}
      />

      <div className="grid gap-4 tablet:grid-cols-2">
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
  );
}
