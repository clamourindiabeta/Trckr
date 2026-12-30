"use client";

import { Capacitor } from "@capacitor/core";

export type MicrophonePermissionStatus = "granted" | "denied" | "prompt" | "insecure";

export const AURA_LIVE_ENABLED_KEY = "aura-live-voice-enabled-v1";
export const AURA_LIVE_ENABLED_EVENT = "aura:live-enabled-change";

export const AURA_WAKE_PHRASE_KEY = "aura-live-wake-phrase-v1";
export const AURA_WAKE_PHRASE_EVENT = "aura:wake-phrase-change";
export const AURA_WAKE_PHRASES = [
  "hey aura",
  "i feel the aura",
  "ok aura",
  "hi aura",
] as const;

export function readWakePhraseEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(AURA_WAKE_PHRASE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setWakePhraseEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AURA_WAKE_PHRASE_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors.
  }
  window.dispatchEvent(
    new CustomEvent<boolean>(AURA_WAKE_PHRASE_EVENT, { detail: enabled }),
  );
}

export function matchWakePhrase(transcript: string): string | null {
  const normalized = transcript.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  for (const phrase of AURA_WAKE_PHRASES) {
    if (normalized.includes(phrase)) return phrase;
  }
  return null;
}

export const MIC_BLOCKED_WEB_MESSAGE =
  "Microphone is permanently blocked by your browser and can't re-prompt until reset. Click the address bar icon → Microphone → Reset / Allow, then tap Try again.";

export const MIC_BLOCKED_NATIVE_MESSAGE =
  "Microphone permission is turned off for Aura. Enable it in Phone Settings → Apps → Aura → Permissions → Microphone.";

export const MIC_INSECURE_CONTEXT_MESSAGE =
  "Microphone requires HTTPS or localhost.";

export function isSecureMicContext(): boolean {
  if (typeof window === "undefined") return true;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export function isNativeMicPlatform(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function readAuraLiveEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(AURA_LIVE_ENABLED_KEY);
    return raw !== "false";
  } catch {
    return true;
  }
}

export function setAuraLiveEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AURA_LIVE_ENABLED_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors.
  }
  window.dispatchEvent(
    new CustomEvent<boolean>(AURA_LIVE_ENABLED_EVENT, { detail: enabled }),
  );
}

/**
 * Checks current microphone permission state via `navigator.permissions.query`
 * (safely wrapped in `try/catch` for Safari/unsupported browsers) and handles
 * insecure HTTP origins cleanly.
 */
export async function checkMicrophonePermission(): Promise<MicrophonePermissionStatus> {
  if (typeof window === "undefined") return "prompt";
  if (!isSecureMicContext()) return "insecure";

  if (typeof window.AuraNative?.checkMicPermission === "function") {
    try {
      const nativeState = window.AuraNative.checkMicPermission();
      if (nativeState === "granted" || nativeState === "denied") {
        return nativeState;
      }
    } catch {
      // Fall through to Web Permissions API.
    }
  }

  try {
    if ("permissions" in navigator && typeof navigator.permissions?.query === "function") {
      const status = await navigator.permissions.query({
        name: "microphone" as PermissionName,
      });
      if (status.state === "granted" || status.state === "denied") {
        return status.state;
      }
      return "prompt";
    }
  } catch {
    // Safari / older WebViews may throw for name: "microphone".
  }

  return "prompt";
}

/**
 * Subscribes to `PermissionStatus.onchange` for microphone permission changes
 * when supported by the browser.
 */
export function subscribeMicrophonePermission(
  onChange: (status: MicrophonePermissionStatus) => void,
): () => void {
  if (typeof window === "undefined" || !isSecureMicContext()) return () => {};
  let disposed = false;
  let permRef: PermissionStatus | null = null;

  const handleChange = () => {
    if (disposed || !permRef) return;
    if (permRef.state === "granted" || permRef.state === "denied") {
      onChange(permRef.state);
    } else {
      onChange("prompt");
    }
  };

  try {
    if ("permissions" in navigator && typeof navigator.permissions?.query === "function") {
      void navigator.permissions
        .query({ name: "microphone" as PermissionName })
        .then((status) => {
          if (disposed) return;
          permRef = status;
          handleChange();
          status.addEventListener("change", handleChange);
        })
        .catch(() => {
          // Unsupported in this browser.
        });
    }
  } catch {
    // Unsupported in this browser.
  }

  return () => {
    disposed = true;
    permRef?.removeEventListener("change", handleChange);
  };
}

/**
 * Requests microphone access directly inside a user click handler using
 * `navigator.mediaDevices.getUserMedia({ audio: true })` and immediately stops
 * the captured tracks so the mic isn't left active.
 */
export async function requestMicrophonePermission(): Promise<MicrophonePermissionStatus> {
  if (typeof window === "undefined") return "prompt";
  if (!isSecureMicContext()) return "insecure";

  if (!navigator.mediaDevices?.getUserMedia) {
    return "denied";
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore stop errors.
      }
    });
    return "granted";
  } catch (err) {
    if (err instanceof DOMException) {
      if (err.name === "SecurityError") return "insecure";
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        return "denied";
      }
    }
    return checkMicrophonePermission();
  }
}
