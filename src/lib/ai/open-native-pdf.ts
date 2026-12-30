"use client";

import { Capacitor } from "@capacitor/core";

export function isNativePdfPlatform(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

/**
 * Writes raw PDF bytes into Capacitor `Directory.Cache` and launches the device's
 * native PDF viewer / system chooser via `@capacitor-community/file-opener`.
 */
export async function openPdfInNativeApp(
  bytes: Uint8Array,
  filename: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isNativePdfPlatform()) {
    return { ok: false, error: "Native PDF viewer is only available in the mobile app." };
  }

  const safeName = filename
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "") || "document.pdf";
  const finalName = safeName.toLowerCase().endsWith(".pdf") ? safeName : `${safeName}.pdf`;

  try {
    const [{ Filesystem, Directory }, { FileOpener }] = await Promise.all([
      import("@capacitor/filesystem"),
      import("@capacitor-community/file-opener"),
    ]);

    const result = await Filesystem.writeFile({
      path: finalName,
      data: uint8ToBase64(bytes),
      directory: Directory.Cache,
    });

    await FileOpener.open({
      filePath: result.uri,
      contentType: "application/pdf",
      openWithDefault: true,
    });

    return { ok: true };
  } catch (err) {
    console.error("[openPdfInNativeApp] Failed to open PDF natively:", err);
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not launch a PDF viewer app on this device.",
    };
  }
}
