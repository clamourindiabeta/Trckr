"use client";

import { Capacitor } from "@capacitor/core";

/**
 * Production Vercel deployment loaded by Capacitor's `server.url` (`capacitor.config.ts`).
 * Used as fallback base URL when running inside a native APK from a local WebView origin.
 */
export const AURA_NATIVE_API_BASE_URL = "https://trckr-six.vercel.app";

/**
 * Resolves an `/api/...` route cleanly on both web browsers and Capacitor APKs.
 * - When already on the live HTTPS deployment (or local `next dev` server), keeps `path` relative.
 * - When running inside `Capacitor.isNativePlatform()` on a local scheme (`capacitor://`, `file://`,
 *   `http://localhost`, `https://localhost`), prefixes `AURA_NATIVE_API_BASE_URL` so relative fetches
 *   never 404 against bundled static assets.
 */
export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (typeof window === "undefined") return normalizedPath;

  if (Capacitor.isNativePlatform()) {
    const origin = window.location.origin || "";
    const isLocalCapacitorOrigin =
      !origin ||
      origin === "null" ||
      origin.startsWith("capacitor://") ||
      origin.startsWith("file://") ||
      /^https?:\/\/localhost(?::\d+)?$/i.test(origin) ||
      /^https?:\/\/127\.0\.0\.1(?::\d+)?$/i.test(origin);

    if (isLocalCapacitorOrigin) {
      return `${AURA_NATIVE_API_BASE_URL}${normalizedPath}`;
    }
  }

  return normalizedPath;
}
