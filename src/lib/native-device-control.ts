"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";

export type DeviceSettingsSection =
  | "wifi"
  | "bluetooth"
  | "brightness"
  | "sound"
  | "accessibility";

export type DeviceVolumeStream = "music" | "ring" | "alarm";

export type DeviceActionPayload =
  | { type: "toggleFlashlight"; params: { on: boolean } }
  | { type: "setVolume"; params: { level: number; stream: DeviceVolumeStream } }
  | { type: "openApp"; params: { packageNameOrLabel: string } }
  | { type: "openSettings"; params: { section: DeviceSettingsSection } }
  | {
      type: "setTimerOrAlarm";
      params: { hour?: number; minute?: number; seconds?: number; label?: string };
    };

export interface BackgroundWakeStatus {
  batteryUnrestricted: boolean;
  overlayGranted: boolean;
  micGranted: boolean;
  serviceRunning: boolean;
}

interface AuraDeviceControlPluginInterface {
  toggleFlashlight(opts: { on: boolean }): Promise<{ ok: boolean; on: boolean }>;
  setVolume(opts: {
    level: number;
    stream: DeviceVolumeStream;
  }): Promise<{ ok: boolean; level: number; stream: string }>;
  openApp(opts: {
    packageNameOrLabel: string;
  }): Promise<{ ok: boolean; app?: string; packageName?: string }>;
  openSettings(opts: {
    section: DeviceSettingsSection;
  }): Promise<{ ok: boolean; section: string }>;
  setTimerOrAlarm(opts: {
    hour?: number;
    minute?: number;
    seconds?: number;
    label?: string;
  }): Promise<{ ok: boolean }>;
  startBackgroundWakeWord(opts?: {
    phrases?: string[];
  }): Promise<{ ok: boolean; running: boolean }>;
  stopBackgroundWakeWord(): Promise<{ ok: boolean; running: boolean }>;
  getBackgroundStatus(): Promise<BackgroundWakeStatus>;
  requestOverlayAndBatteryExemption(opts?: {
    target?: "battery" | "overlay" | "mic" | "both";
  }): Promise<{ ok: boolean }>;
}

export const AuraDeviceControl =
  registerPlugin<AuraDeviceControlPluginInterface>("AuraDeviceControl");

export function isNativeAndroidDeviceControlAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === "android"
  );
}

/**
 * Lightweight parser for direct Android device-control commands spoken or typed in Aura.
 * Returns structured `{ type, params }` plus a concise natural reply, or `null` for normal chat.
 */
export function matchDeviceControlCommand(
  rawText: string,
): { action: DeviceActionPayload; reply: string } | null {
  const clean = rawText.trim().toLowerCase().replace(/[.?!]+$/g, "").replace(/\s+/g, " ");
  if (!clean) return null;

  // Flashlight / Torch
  if (/\b(?:turn\s+on|enable|switch\s+on|start)\s+(?:the\s+)?(?:flashlight|torch|light)\b/.test(clean)) {
    return {
      action: { type: "toggleFlashlight", params: { on: true } },
      reply: "Flashlight turned on.",
    };
  }
  if (/\b(?:turn\s+off|disable|switch\s+off|stop)\s+(?:the\s+)?(?:flashlight|torch|light)\b/.test(clean)) {
    return {
      action: { type: "toggleFlashlight", params: { on: false } },
      reply: "Flashlight turned off.",
    };
  }

  // Volume
  const volMatch = /\b(?:set\s+)?(?:the\s+)?(?:(media|music|ring|ringer|alarm)\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*%?/.exec(clean);
  if (volMatch) {
    const rawStream = volMatch[1] ?? "music";
    const stream: DeviceVolumeStream =
      rawStream === "ring" || rawStream === "ringer"
        ? "ring"
        : rawStream === "alarm"
          ? "alarm"
          : "music";
    const level = Math.max(0, Math.min(100, Number(volMatch[2])));
    return {
      action: { type: "setVolume", params: { level, stream } },
      reply: `Set ${stream} volume to ${level}%.`,
    };
  }

  // Open specific settings pages
  if (/\b(?:open|show|go\s+to)\s+(?:the\s+)?wi-?fi(?:\s+settings)?\b/.test(clean)) {
    return {
      action: { type: "openSettings", params: { section: "wifi" } },
      reply: "Opening Wi-Fi settings.",
    };
  }
  if (/\b(?:open|show|go\s+to)\s+(?:the\s+)?bluetooth(?:\s+settings)?\b/.test(clean)) {
    return {
      action: { type: "openSettings", params: { section: "bluetooth" } },
      reply: "Opening Bluetooth settings.",
    };
  }
  if (/\b(?:open|show|go\s+to)\s+(?:the\s+)?(?:brightness|display)(?:\s+settings)?\b/.test(clean)) {
    return {
      action: { type: "openSettings", params: { section: "brightness" } },
      reply: "Opening display settings.",
    };
  }
  if (/\b(?:open|show|go\s+to)\s+(?:the\s+)?sound(?:\s+settings)?\b/.test(clean)) {
    return {
      action: { type: "openSettings", params: { section: "sound" } },
      reply: "Opening sound settings.",
    };
  }
  if (/\b(?:open|show|go\s+to)\s+(?:the\s+)?accessibility(?:\s+settings)?\b/.test(clean)) {
    return {
      action: { type: "openSettings", params: { section: "accessibility" } },
      reply: "Opening accessibility settings.",
    };
  }

  // Alarm (e.g. "set an alarm for 6:30 am", "alarm 7 pm")
  const alarmMatch = /\b(?:set\s+(?:an\s+)?alarm\s+(?:for|at)\s+)(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/.exec(clean);
  if (alarmMatch) {
    let hour = Number(alarmMatch[1]);
    const minute = alarmMatch[2] ? Number(alarmMatch[2]) : 0;
    const meridiem = alarmMatch[3];
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return {
        action: { type: "setTimerOrAlarm", params: { hour, minute, label: "Aura Alarm" } },
        reply: `Setting an alarm for ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}.`,
      };
    }
  }

  // Timer (e.g. "set a timer for 10 minutes", "timer 30 seconds")
  const timerMatch = /\b(?:set\s+(?:a\s+)?timer\s+for\s+)(\d+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/.exec(clean);
  if (timerMatch) {
    const qty = Number(timerMatch[1]);
    const unit = timerMatch[2] ?? "minutes";
    const seconds = unit.startsWith("h")
      ? qty * 3600
      : unit.startsWith("m")
        ? qty * 60
        : qty;
    if (seconds > 0) {
      return {
        action: { type: "setTimerOrAlarm", params: { seconds, label: "Aura Timer" } },
        reply: `Starting a timer for ${qty} ${unit}.`,
      };
    }
  }

  // Open installed app (WhatsApp, YouTube, Instagram, Spotify, Chrome, Camera, Clock, etc.)
  const appMatch = /\b(?:open|launch)\s+(whatsapp|youtube|instagram|spotify|chrome|camera|clock|maps|google maps|gmail|mail|telegram|settings)\b/.exec(clean);
  if (appMatch && appMatch[1]) {
    const label = appMatch[1];
    return {
      action: { type: "openApp", params: { packageNameOrLabel: label } },
      reply: `Opening ${label.charAt(0).toUpperCase() + label.slice(1)}.`,
    };
  }

  return null;
}

export async function executeDeviceAction(
  action: DeviceActionPayload,
): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeAndroidDeviceControlAvailable()) {
    return { ok: false, error: "Device controls are only available inside the Android APK." };
  }
  try {
    switch (action.type) {
      case "toggleFlashlight":
        await AuraDeviceControl.toggleFlashlight(action.params);
        return { ok: true };
      case "setVolume":
        await AuraDeviceControl.setVolume(action.params);
        return { ok: true };
      case "openApp":
        await AuraDeviceControl.openApp(action.params);
        return { ok: true };
      case "openSettings":
        await AuraDeviceControl.openSettings(action.params);
        return { ok: true };
      case "setTimerOrAlarm":
        await AuraDeviceControl.setTimerOrAlarm(action.params);
        return { ok: true };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Device action failed.",
    };
  }
}
