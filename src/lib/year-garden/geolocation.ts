import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";

export type CoordinatesResult =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; reason: "denied" | "unavailable"; error: string };

const NATIVE_DENIED_MESSAGE =
  "Location permission is denied. Enable Location for Aura in your device settings to sync live weather.";
const WEB_DENIED_MESSAGE =
  "Location permission is blocked. Allow Location in your browser settings to sync live weather.";
const UNAVAILABLE_MESSAGE =
  "Could not determine your location right now. Using manual weather mode.";

/**
 * Resolves device coordinates using `@capacitor/geolocation` on native Android/iOS
 * (explicitly checking & requesting runtime permissions first) and falls back cleanly
 * to `navigator.geolocation` on standard web browsers.
 */
export async function getCurrentCoordinates(options?: {
  timeoutMs?: number;
  maximumAgeMs?: number;
}): Promise<CoordinatesResult> {
  const timeout = options?.timeoutMs ?? 7000;
  const maximumAge = options?.maximumAgeMs ?? 15 * 60 * 1000;

  if (Capacitor.isNativePlatform()) {
    try {
      let status = await Geolocation.checkPermissions();
      const isGranted = (s: { location: string; coarseLocation: string }) =>
        s.location === "granted" || s.coarseLocation === "granted";

      if (!isGranted(status)) {
        status = await Geolocation.requestPermissions();
      }

      if (!isGranted(status)) {
        return {
          ok: false,
          reason: "denied",
          error: NATIVE_DENIED_MESSAGE,
        };
      }

      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout,
        maximumAge,
      });

      return {
        ok: true,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/denied|permission/i.test(msg)) {
        return {
          ok: false,
          reason: "denied",
          error: NATIVE_DENIED_MESSAGE,
        };
      }
      return {
        ok: false,
        reason: "unavailable",
        error: UNAVAILABLE_MESSAGE,
      };
    }
  }

  if (typeof window === "undefined" || !("geolocation" in navigator)) {
    return {
      ok: false,
      reason: "unavailable",
      error: "Location is unavailable in this browser.",
    };
  }

  try {
    const position = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout,
        maximumAge,
      });
    });

    return {
      ok: true,
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
    };
  } catch (err) {
    const geoErr = err as { code?: number; message?: string } | null;
    if (geoErr?.code === 1 || /denied|permission/i.test(geoErr?.message ?? "")) {
      return {
        ok: false,
        reason: "denied",
        error: WEB_DENIED_MESSAGE,
      };
    }
    return {
      ok: false,
      reason: "unavailable",
      error: UNAVAILABLE_MESSAGE,
    };
  }
}
