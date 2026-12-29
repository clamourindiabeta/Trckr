import { pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";

export const FOLDER_LOCK_MIN_LENGTH = 4;
export const FOLDER_LOCK_MAX_FAILED_ATTEMPTS = 5;
export const FOLDER_LOCK_COOLDOWN_MS = 60_000;
export const FOLDER_LOCK_AUTO_RELOCK_MS = 10 * 60 * 1000; // 10 minutes
const PBKDF2_ITERATIONS = 120_000;
const PBKDF2_KEYLEN = 32;

/** Server-only record stored inside `profiles.custom_colours.resource_folder_locks[folderId]`. */
export interface StoredFolderLockRecord {
  isLocked: boolean;
  passwordHash: string;
  salt: string;
  faceLockEnabled: boolean;
  webauthnCredentialId: string | null;
  failedAttempts: number;
  lockedUntil: string | null;
  updatedAt: string;
}

/** Safe client-facing lock summary (NEVER includes passwordHash or salt). */
export interface PublicFolderLockState {
  isLocked: boolean;
  faceLockEnabled: boolean;
  webauthnCredentialId: string | null;
  lockedUntil: string | null;
}

export function hashFolderPassword(password: string, saltHex?: string): {
  passwordHash: string;
  salt: string;
} {
  const salt = saltHex ?? randomBytes(16).toString("hex");
  const derived = pbkdf2Sync(
    password,
    salt,
    PBKDF2_ITERATIONS,
    PBKDF2_KEYLEN,
    "sha256",
  );
  return {
    passwordHash: derived.toString("hex"),
    salt,
  };
}

export function verifyFolderPassword(
  password: string,
  salt: string,
  expectedHashHex: string,
): boolean {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const derived = pbkdf2Sync(
      password,
      salt,
      PBKDF2_ITERATIONS,
      PBKDF2_KEYLEN,
      "sha256",
    );
    const expected = Buffer.from(expectedHashHex, "hex");
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function validateFolderPasscode(password: string): string | null {
  if (typeof password !== "string" || password.length < FOLDER_LOCK_MIN_LENGTH) {
    return `Enter a passcode of at least ${FOLDER_LOCK_MIN_LENGTH} characters.`;
  }
  if (password.length > 128) {
    return "Passcode must be 128 characters or fewer.";
  }
  return null;
}

export function parseStoredFolderLocks(
  raw: unknown,
): Record<string, StoredFolderLockRecord> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, StoredFolderLockRecord> = {};
  for (const [folderId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const rec = value as Record<string, unknown>;
    if (
      typeof rec.passwordHash === "string" &&
      typeof rec.salt === "string" &&
      Boolean(rec.isLocked)
    ) {
      out[folderId] = {
        isLocked: true,
        passwordHash: rec.passwordHash,
        salt: rec.salt,
        faceLockEnabled: Boolean(rec.faceLockEnabled),
        webauthnCredentialId:
          typeof rec.webauthnCredentialId === "string" && rec.webauthnCredentialId
            ? rec.webauthnCredentialId
            : null,
        failedAttempts:
          typeof rec.failedAttempts === "number" && Number.isFinite(rec.failedAttempts)
            ? Math.max(0, Math.floor(rec.failedAttempts))
            : 0,
        lockedUntil: typeof rec.lockedUntil === "string" ? rec.lockedUntil : null,
        updatedAt:
          typeof rec.updatedAt === "string"
            ? rec.updatedAt
            : new Date().toISOString(),
      };
    }
  }
  return out;
}

/** Strips sensitive hash & salt before sending lock metadata to any client component. */
export function toPublicFolderLockMap(
  stored: Record<string, StoredFolderLockRecord>,
): Record<string, PublicFolderLockState> {
  const out: Record<string, PublicFolderLockState> = {};
  for (const [folderId, rec] of Object.entries(stored)) {
    if (!rec.isLocked) continue;
    out[folderId] = {
      isLocked: true,
      faceLockEnabled: rec.faceLockEnabled,
      webauthnCredentialId: rec.faceLockEnabled ? rec.webauthnCredentialId : null,
      lockedUntil: rec.lockedUntil,
    };
  }
  return out;
}

export function isCooldownActive(
  lockedUntil: string | null,
  nowMs = Date.now(),
): { active: boolean; remainingSeconds: number } {
  if (!lockedUntil) return { active: false, remainingSeconds: 0 };
  const targetMs = Date.parse(lockedUntil);
  if (!Number.isFinite(targetMs) || targetMs <= nowMs) {
    return { active: false, remainingSeconds: 0 };
  }
  return {
    active: true,
    remainingSeconds: Math.ceil((targetMs - nowMs) / 1000),
  };
}

export function applyFailedUnlockAttempt(
  rec: StoredFolderLockRecord,
  nowMs = Date.now(),
): { updated: StoredFolderLockRecord; cooldownSeconds: number } {
  const nextAttempts = rec.failedAttempts + 1;
  if (nextAttempts >= FOLDER_LOCK_MAX_FAILED_ATTEMPTS) {
    const lockedUntil = new Date(nowMs + FOLDER_LOCK_COOLDOWN_MS).toISOString();
    return {
      updated: {
        ...rec,
        failedAttempts: nextAttempts,
        lockedUntil,
      },
      cooldownSeconds: Math.ceil(FOLDER_LOCK_COOLDOWN_MS / 1000),
    };
  }
  return {
    updated: {
      ...rec,
      failedAttempts: nextAttempts,
      lockedUntil: null,
    },
    cooldownSeconds: 0,
  };
}

/**
 * Returns the complete set of folder IDs that are currently locked, including
 * nested subfolders inside any locked parent folder.
 */
export function collectLockedFolderIds(
  folders: ReadonlyArray<{ id: string; parent_id: string | null }>,
  directlyLockedIds: ReadonlySet<string>,
): Set<string> {
  const locked = new Set<string>(directlyLockedIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of folders) {
      if (folder.parent_id && locked.has(folder.parent_id) && !locked.has(folder.id)) {
        locked.add(folder.id);
        changed = true;
      }
    }
  }
  return locked;
}
