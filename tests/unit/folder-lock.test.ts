import { describe, expect, it } from "vitest";
import {
  FOLDER_LOCK_MAX_FAILED_ATTEMPTS,
  applyFailedUnlockAttempt,
  collectLockedFolderIds,
  hashFolderPassword,
  isCooldownActive,
  parseStoredFolderLocks,
  toPublicFolderLockMap,
  validateFolderPasscode,
  verifyFolderPassword,
  type StoredFolderLockRecord,
} from "@/lib/resources/folder-lock";

describe("resource folder lock security helpers", () => {
  it("hashes passcodes with salted PBKDF2 and verifies in constant time", () => {
    const { passwordHash, salt } = hashFolderPassword("2468");
    expect(passwordHash).not.toContain("2468");
    expect(passwordHash.length).toBe(64);
    expect(verifyFolderPassword("2468", salt, passwordHash)).toBe(true);
    expect(verifyFolderPassword("9999", salt, passwordHash)).toBe(false);
    expect(validateFolderPasscode("12")).toBeTruthy();
    expect(validateFolderPasscode("1234")).toBeNull();
  });

  it("strips passwordHash and salt from public lock state projection", () => {
    const { passwordHash, salt } = hashFolderPassword("secret");
    const stored = parseStoredFolderLocks({
      "folder-1": {
        isLocked: true,
        passwordHash,
        salt,
        faceLockEnabled: true,
        webauthnCredentialId: "cred-123",
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: "2027-01-01T00:00:00Z",
      },
    });
    const publicMap = toPublicFolderLockMap(stored);
    expect(publicMap["folder-1"]).toEqual({
      isLocked: true,
      faceLockEnabled: true,
      webauthnCredentialId: "cred-123",
      lockedUntil: null,
    });
    expect("passwordHash" in (publicMap["folder-1"] as object)).toBe(false);
    expect("salt" in (publicMap["folder-1"] as object)).toBe(false);
  });

  it("enforces cooldown after 5 consecutive failed attempts", () => {
    const { passwordHash, salt } = hashFolderPassword("secret");
    let rec: StoredFolderLockRecord = {
      isLocked: true,
      passwordHash,
      salt,
      faceLockEnabled: false,
      webauthnCredentialId: null,
      failedAttempts: 0,
      lockedUntil: null,
      updatedAt: "2027-01-01T00:00:00Z",
    };

    const now = 1_700_000_000_000;
    for (let i = 1; i < FOLDER_LOCK_MAX_FAILED_ATTEMPTS; i += 1) {
      const res = applyFailedUnlockAttempt(rec, now);
      rec = res.updated;
      expect(res.cooldownSeconds).toBe(0);
    }
    const fifth = applyFailedUnlockAttempt(rec, now);
    expect(fifth.cooldownSeconds).toBe(60);
    expect(isCooldownActive(fifth.updated.lockedUntil, now).active).toBe(true);
    expect(isCooldownActive(fifth.updated.lockedUntil, now + 61_000).active).toBe(false);
  });

  it("collects locked subfolders recursively so contents never leak", () => {
    const folders = [
      { id: "root", parent_id: null },
      { id: "child", parent_id: "root" },
      { id: "grandchild", parent_id: "child" },
      { id: "open", parent_id: null },
    ];
    const locked = collectLockedFolderIds(folders, new Set(["root"]));
    expect(locked.has("root")).toBe(true);
    expect(locked.has("child")).toBe(true);
    expect(locked.has("grandchild")).toBe(true);
    expect(locked.has("open")).toBe(false);
  });
});
