"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import type { PublicFolderLockState } from "@/lib/resources/folder-lock";
import {
  isPlatformBiometricAvailable,
  registerPlatformBiometric,
  verifyPlatformBiometric,
} from "@/lib/resources/webauthn-client";
import { cn } from "@/lib/utils/cn";
import type { ResourceFileWithKind, ResourceFolder } from "@/types/resources";

const FIELD_CLASS =
  "w-full min-h-[44px] rounded-xl border border-divider/70 bg-paper px-3.5 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15 disabled:opacity-55";

export function LockGlyph({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="4.5" y="11" width="15" height="9.5" rx="2.5" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </svg>
  );
}

export function FaceIdGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M7 3H5a2 2 0 0 0-2 2v2M17 3h2a2 2 0 0 1 2 2v2M7 21H5a2 2 0 0 1-2-2v-2M17 21h2a2 2 0 0 0 2-2v-2" />
      <path d="M9 10v1M15 10v1M12 10v3.5h-1M9 16.2c.8.8 1.9 1.2 3 1.2s2.2-.4 3-1.2" />
    </svg>
  );
}

export interface SetFolderLockModalProps {
  open: boolean;
  folder: ResourceFolder | null;
  existingLock: PublicFolderLockState | null;
  userId: string;
  onClose: () => void;
  onSaved: (folderId: string, lock: PublicFolderLockState | null, message: string) => void;
}

export function SetFolderLockModal({
  open,
  folder,
  existingLock,
  userId,
  onClose,
  onSaved,
}: SetFolderLockModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const isManaging = Boolean(existingLock?.isLocked);

  const [mode, setMode] = useState<"set" | "change" | "remove">(
    isManaging ? "change" : "set",
  );
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [faceLockEnabled, setFaceLockEnabled] = useState(
    Boolean(existingLock?.faceLockEnabled),
  );
  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleClose = () => {
    if (!busy) onClose();
  };

  useFocusTrap(open, modalRef, handleClose);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void isPlatformBiometricAvailable().then((avail) => {
      if (active) setBioAvailable(avail);
    });
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      active = false;
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || !folder) return null;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    if (mode === "remove") {
      if (!currentPassword.trim()) {
        setError("Enter the current passcode to remove the lock.");
        return;
      }
      setBusy(true);
      try {
        const res = await fetch("/api/resources/lock", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "remove",
            folderId: folder.id,
            currentPassword,
          }),
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) {
          setError(json.error ?? "Could not remove folder lock.");
          return;
        }
        onSaved(folder.id, null, `Unlocked "${folder.name}" permanently.`);
        onClose();
      } catch {
        setError("No connection right now. Please try again.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 4) {
      setError("Use at least 4 characters for your passcode.");
      return;
    }
    if (password !== confirm) {
      setError("Passcodes do not match.");
      return;
    }
    if (mode === "change" && !currentPassword.trim()) {
      setError("Enter your current passcode first.");
      return;
    }

    setBusy(true);
    try {
      let credentialId: string | null = existingLock?.webauthnCredentialId ?? null;
      let enableFace = faceLockEnabled;

      if (faceLockEnabled && !credentialId) {
        const reg = await registerPlatformBiometric(userId, folder.name);
        if (!reg.ok) {
          enableFace = false;
          setError(reg.error);
          setBusy(false);
          return;
        }
        credentialId = reg.credentialId;
      }

      const res = await fetch("/api/resources/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: mode,
          folderId: folder.id,
          currentPassword: mode === "change" ? currentPassword : "",
          password,
          faceLockEnabled: enableFace,
          webauthnCredentialId: enableFace ? credentialId : null,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        lock?: PublicFolderLockState;
      };
      if (!res.ok || !json.lock) {
        setError(json.error ?? "Could not save folder lock.");
        return;
      }
      onSaved(
        folder.id,
        json.lock,
        mode === "change"
          ? `Updated lock for "${folder.name}".`
          : `Locked "${folder.name}".`,
      );
      onClose();
    } catch {
      setError("No connection right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleFaceVerifyAction = async (nextAction: "remove") => {
    if (!existingLock?.webauthnCredentialId || busy) return;
    setBusy(true);
    setError(null);
    const bio = await verifyPlatformBiometric(existingLock.webauthnCredentialId);
    if (!bio.ok) {
      setError(bio.error);
      setBusy(false);
      return;
    }
    try {
      const res = await fetch("/api/resources/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: nextAction,
          folderId: folder.id,
          verifiedCredentialId: bio.credentialId,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Could not remove lock.");
        return;
      }
      onSaved(folder.id, null, `Removed lock from "${folder.name}".`);
      onClose();
    } catch {
      setError("No connection right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-md rounded-[24px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sage-soft text-sage-deep">
              <LockGlyph className="h-5 w-5" />
            </span>
            <div>
              <h2 id={titleId} className="font-heading text-xl font-medium text-ink">
                {isManaging ? "Manage folder lock" : "Lock folder"}
              </h2>
              <p className="text-xs text-muted truncate max-w-[240px]">{folder.name}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted hover:bg-divider/40 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {isManaging ? (
          <div className="mt-4 inline-flex w-full rounded-full bg-divider/40 p-1">
            {([
              { id: "change", label: "Change password" },
              { id: "remove", label: "Remove lock" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError(null);
                }}
                className={cn(
                  "min-h-[40px] flex-1 rounded-full text-xs font-semibold transition cursor-pointer",
                  mode === tab.id
                    ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                    : "text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3.5">
          {isManaging ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fl-current" className="text-xs font-medium text-muted">
                Current passcode
              </label>
              <input
                id="fl-current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current passcode"
                className={FIELD_CLASS}
              />
            </div>
          ) : null}

          {mode !== "remove" ? (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="fl-new" className="text-xs font-medium text-muted">
                  {mode === "change" ? "New passcode" : "Passcode (4+ characters)"}
                </label>
                <input
                  id="fl-new"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Choose a passcode"
                  className={FIELD_CLASS}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="fl-confirm" className="text-xs font-medium text-muted">
                  Confirm passcode
                </label>
                <input
                  id="fl-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Re-enter passcode"
                  className={FIELD_CLASS}
                />
              </div>

              <div className="flex flex-col gap-2 rounded-2xl border border-divider/60 bg-paper/70 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <FaceIdGlyph className="h-4 w-4 text-sage-deep" />
                    <span className="text-xs font-semibold text-ink">
                      Enable Face Lock
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={faceLockEnabled}
                    disabled={bioAvailable === false}
                    onClick={() => setFaceLockEnabled((v) => !v)}
                    className={cn(
                      "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition cursor-pointer disabled:opacity-45",
                      faceLockEnabled ? "bg-btn-primary-bg" : "bg-divider",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-5 w-5 transform rounded-full bg-surface shadow transition",
                        faceLockEnabled ? "translate-x-6" : "translate-x-1",
                      )}
                    />
                  </button>
                </div>
                <p className="text-[11px] text-muted">
                  {bioAvailable === false
                    ? "Face Lock isn't available on this device — password unlock is enabled."
                    : "Uses your device's native Face ID, Windows Hello Face, or biometric unlock."}
                </p>
              </div>
            </>
          ) : existingLock?.faceLockEnabled && existingLock.webauthnCredentialId ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleFaceVerifyAction("remove")}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sage/50 bg-sage-soft text-xs font-semibold text-sage-deep hover:opacity-90 cursor-pointer"
            >
              <FaceIdGlyph className="h-4 w-4" />
              <span>Remove lock with Face Lock</span>
            </button>
          ) : null}

          {error ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-divider/60 pt-4">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-muted hover:bg-divider/40 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className={cn(
                "min-h-[44px] rounded-xl px-5 text-sm font-semibold shadow-[var(--shadow-1)] cursor-pointer disabled:opacity-60",
                mode === "remove"
                  ? "bg-danger text-white hover:opacity-90"
                  : "bg-btn-primary-bg text-btn-primary-fg hover:bg-btn-primary-hover",
              )}
            >
              {busy
                ? "Saving…"
                : mode === "remove"
                  ? "Remove lock"
                  : mode === "change"
                    ? "Update lock"
                    : "Lock folder"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface UnlockFolderModalProps {
  open: boolean;
  folder: ResourceFolder | null;
  lockState: PublicFolderLockState | null;
  onClose: () => void;
  onUnlocked: (
    folderId: string,
    files: ResourceFileWithKind[],
    expiresAt: string,
  ) => void;
}

export function UnlockFolderModal({
  open,
  folder,
  lockState,
  onClose,
  onUnlocked,
}: UnlockFolderModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);

  const handleClose = () => {
    if (!busy) onClose();
  };

  useFocusTrap(open, modalRef, handleClose);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  if (!open || !folder || !lockState) return null;

  const triggerShake = () => {
    setShaking(false);
    window.requestAnimationFrame(() => setShaking(true));
  };

  const handleFaceUnlock = async () => {
    if (!lockState.webauthnCredentialId || busy || cooldown > 0) return;
    setBusy(true);
    setError(null);
    const bio = await verifyPlatformBiometric(lockState.webauthnCredentialId);
    if (!bio.ok) {
      setError(bio.error);
      setBusy(false);
      return;
    }
    try {
      const res = await fetch("/api/resources/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          folderId: folder.id,
          credentialId: bio.credentialId,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        cooldownSeconds?: number;
        files?: ResourceFileWithKind[];
        expiresAt?: string;
      };
      if (!res.ok) {
        setError(json.error ?? "Face Lock failed.");
        if (json.cooldownSeconds) setCooldown(json.cooldownSeconds);
        triggerShake();
        return;
      }
      onUnlocked(folder.id, json.files ?? [], json.expiresAt ?? "");
      onClose();
    } catch {
      setError("No connection right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordUnlock = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || cooldown > 0) return;
    if (!password) {
      setError("Enter your passcode.");
      triggerShake();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/resources/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          folderId: folder.id,
          password,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        cooldownSeconds?: number;
        files?: ResourceFileWithKind[];
        expiresAt?: string;
      };
      if (!res.ok) {
        setError(json.error ?? "Incorrect passcode.");
        if (json.cooldownSeconds) setCooldown(json.cooldownSeconds);
        triggerShake();
        return;
      }
      onUnlocked(folder.id, json.files ?? [], json.expiresAt ?? "");
      onClose();
    } catch {
      setError("No connection right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onAnimationEnd={() => setShaking(false)}
        className={cn(
          "w-full max-w-sm rounded-[24px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-2xl outline-none",
          shaking && "modal-shake",
        )}
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sage-soft text-sage-deep">
            <LockGlyph className="h-6 w-6" />
          </span>
          <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
            Unlock folder
          </h2>
          <p className="text-xs text-muted">{folder.name}</p>
        </div>

        <div className="mt-5 flex flex-col gap-3.5">
          {lockState.faceLockEnabled && lockState.webauthnCredentialId ? (
            <>
              <button
                type="button"
                disabled={busy || cooldown > 0}
                onClick={() => void handleFaceUnlock()}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover cursor-pointer disabled:opacity-55"
              >
                <FaceIdGlyph className="h-4 w-4" />
                <span>Unlock with Face Lock</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-muted">
                <span className="h-px flex-1 bg-divider" />
                <span>or enter password</span>
                <span className="h-px flex-1 bg-divider" />
              </div>
            </>
          ) : null}

          <form onSubmit={handlePasswordUnlock} className="flex flex-col gap-3">
            <label htmlFor="unlock-passcode" className="sr-only">
              Folder passcode
            </label>
            <input
              id="unlock-passcode"
              type="password"
              autoComplete="current-password"
              disabled={busy || cooldown > 0}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter passcode"
              className={FIELD_CLASS}
              autoFocus={!lockState.faceLockEnabled}
            />

            {error ? (
              <p role="alert" className="text-center text-xs font-medium text-danger">
                {error}
              </p>
            ) : null}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[44px] flex-1 rounded-full border border-divider bg-bg text-xs font-semibold text-ink hover:bg-divider/40 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || cooldown > 0}
                className={cn(
                  "min-h-[44px] flex-1 rounded-full text-xs font-semibold shadow-[var(--shadow-1)] cursor-pointer disabled:opacity-55",
                  lockState.faceLockEnabled
                    ? "border border-sage/50 bg-sage-soft text-sage-deep hover:opacity-90"
                    : "bg-btn-primary-bg text-btn-primary-fg hover:bg-btn-primary-hover",
                )}
              >
                {cooldown > 0 ? `Wait ${cooldown}s` : busy ? "Checking…" : "Unlock"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
