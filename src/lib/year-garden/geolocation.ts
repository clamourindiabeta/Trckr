import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";

export type LocationPermissionStatus = "granted" | "denied" | "prompt";

export type CoordinatesResult =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; reason: "denied" | "unavailable"; error: string };

const NATIVE_DENIED_MESSAGE =
  "Location permission is denied. Enable Location in Phone Settings → Apps → Aura → Permissions → Location.";
const WEB_DENIED_MESSAGE =
  "Location permission is blocked. Allow Location in your browser site settings to sync live weather.";
const UNAVAILABLE_MESSAGE =
  "Could not determine your location right now. Using manual weather mode.";

export function isNativeLocationPlatform(): boolean {
  return Capacitor.isNativePlatform();
}

function normalizeCapacitorStatus(status: {
  location: string;
  coarseLocation: string;
}): LocationPermissionStatus {
  if (status.location === "granted" || status.coarseLocation === "granted") {
    return "granted";
  }
  if (status.location === "denied" && status.coarseLocation === "denied") {
    return "denied";
  }
  if (status.location === "prompt-with-rationale" || status.coarseLocation === "prompt-with-rationale") {
    return "prompt";
  }
  if (status.location === "denied" || status.coarseLocation === "denied") {
    return "denied";
  }
  return "prompt";
}

/**
 * Checks current location permission status across both native Capacitor
 * (`@capacitor/geolocation`) and web browsers (`navigator.permissions`).
 */
export async function checkLocationPermission(): Promise<LocationPermissionStatus> {
  if (typeof window === "undefined") return "prompt";

  if (Capacitor.isNativePlatform()) {
    try {
      const status = await Geolocation.checkPermissions();
      return normalizeCapacitorStatus(status);
    } catch {
      return "prompt";
    }
  }

  if (!("geolocation" in navigator)) {
    return "denied";
  }

  try {
    if ("permissions" in navigator && typeof navigator.permissions?.query === "function") {
      const perm = await navigator.permissions.query({
        name: "geolocation" as PermissionName,
      });
      if (perm.state === "granted" || perm.state === "denied") {
        return perm.state;
      }
      return "prompt";
    }
  } catch {
    // Fallback for browsers (like older Safari) that don't support Permissions API for geolocation.
  }

  return "prompt";
}

/**
 * Requests location permission natively via `@capacitor/geolocation` or by
 * invoking `navigator.geolocation.getCurrentPosition()` on web browsers.
 */
export async function requestLocationPermission(): Promise<LocationPermissionStatus> {
  if (typeof window === "undefined") return "prompt";

  if (Capacitor.isNativePlatform()) {
    try {
      const requested = await Geolocation.requestPermissions();
      return normalizeCapacitorStatus(requested);
    } catch {
      return "denied";
    }
  }

  if (!("geolocation" in navigator)) {
    return "denied";
  }

  return new Promise<LocationPermissionStatus>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      () => resolve("granted"),
      (err) => {
        if (err.code === 1) {
          resolve("denied");
        } else {
          // Timeout / position unavailable doesn't necessarily mean permission denied.
          void checkLocationPermission().then(resolve);
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 15 * 60 * 1000,
      },
    );
  });
}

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
      let status = normalizeCapacitorStatus(await Geolocation.checkPermissions());
      if (status !== "granted") {
        status = normalizeCapacitorStatus(await Geolocation.requestPermissions());
      }
      if (status !== "granted") {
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
