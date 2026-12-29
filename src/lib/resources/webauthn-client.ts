"use client";

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - (padded.length % 4)) % 4);
  const binary = atob(padded + padding);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!window.PublicKeyCredential) return false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Registers a native platform authenticator credential (Face ID / Windows Hello Face /
 * Android Biometrics). Returns the base64url credential ID.
 */
export async function registerPlatformBiometric(
  userId: string,
  folderName: string,
): Promise<{ ok: true; credentialId: string } | { ok: false; error: string }> {
  const available = await isPlatformBiometricAvailable();
  if (!available) {
    return {
      ok: false,
      error: "Face Lock isn't available on this device — password unlock is enabled.",
    };
  }

  try {
    const challengeBuffer = new ArrayBuffer(32);
    crypto.getRandomValues(new Uint8Array(challengeBuffer));
    const userIdBytes = new TextEncoder().encode(userId.slice(0, 32));
    const userIdBuffer = new ArrayBuffer(userIdBytes.length);
    new Uint8Array(userIdBuffer).set(userIdBytes);

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: challengeBuffer,
        rp: { name: "TRCKR" },
        user: {
          id: userIdBuffer,
          name: `folder-${folderName.slice(0, 24)}`,
          displayName: `TRCKR · ${folderName.slice(0, 24)}`,
        },
        pubKeyCredParams: [
          { alg: -7, type: "public-key" },
          { alg: -257, type: "public-key" },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
        },
        timeout: 60_000,
      },
    });

    if (!(credential instanceof PublicKeyCredential)) {
      return { ok: false, error: "Could not complete biometric setup." };
    }
    return { ok: true, credentialId: bufferToBase64Url(credential.rawId) };
  } catch {
    return {
      ok: false,
      error: "Biometric setup was cancelled or unavailable. You can still use password unlock.",
    };
  }
}

/**
 * Prompts native platform biometric verification (Face ID / Windows Hello / Biometrics)
 * for an existing credential ID.
 */
export async function verifyPlatformBiometric(
  credentialId: string,
): Promise<{ ok: true; credentialId: string } | { ok: false; error: string }> {
  const available = await isPlatformBiometricAvailable();
  if (!available) {
    return {
      ok: false,
      error: "Face Lock isn't available on this device. Enter your passcode instead.",
    };
  }

  try {
    const challengeBuffer = new ArrayBuffer(32);
    crypto.getRandomValues(new Uint8Array(challengeBuffer));
    const allowId = base64UrlToUint8Array(credentialId);

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: challengeBuffer,
        allowCredentials: [{ id: allowId, type: "public-key" }],
        userVerification: "required",
        timeout: 60_000,
      },
    });

    if (!(assertion instanceof PublicKeyCredential)) {
      return { ok: false, error: "Face Lock verification did not complete." };
    }
    return { ok: true, credentialId: bufferToBase64Url(assertion.rawId) };
  } catch {
    return {
      ok: false,
      error: "Face Lock was cancelled or not recognized. Try again or use your passcode.",
    };
  }
}
