"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { updateAvatarPathAction } from "@/lib/data/profile-actions";
import { createClient } from "@/lib/data/supabase/client";
import { cn } from "@/lib/utils/cn";

const ALLOWED_TYPES: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB (matches `planner` bucket limit)

export interface AvatarUploaderProps {
  userId: string;
  initialAvatarUrl: string | null;
  initialAvatarPath: string | null;
  initials: string;
  displayName: string;
  onNotify: (opts: { message: string; tone: "success" | "error" }) => void;
}

export function AvatarUploader({
  userId,
  initialAvatarUrl,
  initialAvatarPath,
  initials,
  displayName,
  onNotify,
}: AvatarUploaderProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const blobUrlRef = useRef<string | null>(null);

  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [hasStoredAvatar, setHasStoredAvatar] = useState(
    Boolean(initialAvatarPath || initialAvatarUrl),
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
    };
  }, []);

  const clearPreviewBlob = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;

    const ext = ALLOWED_TYPES[file.type];
    if (!ext) {
      onNotify({
        message: "Please choose a JPG, PNG, or WebP image.",
        tone: "error",
      });
      return;
    }
    if (file.size > MAX_BYTES) {
      onNotify({
        message: "Profile photo must be 5 MB or smaller.",
        tone: "error",
      });
      return;
    }

    const previousUrl = avatarUrl;
    const previousStored = hasStoredAvatar;
    const localPreview = URL.createObjectURL(file);
    clearPreviewBlob();
    blobUrlRef.current = localPreview;
    setAvatarUrl(localPreview);
    setBusy(true);

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: authErr,
      } = await supabase.auth.getUser();

      if (authErr || !user) {
        throw new Error("Your session expired. Please sign in again.");
      }

      const ownerId = user.id || userId;
      const storagePath = `${ownerId}/avatar-${crypto.randomUUID()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("planner")
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) {
        throw new Error(uploadError.message || "Could not upload profile photo.");
      }

      const res = await updateAvatarPathAction(storagePath);
      if (!res.ok) {
        await supabase.storage.from("planner").remove([storagePath]).catch(() => {});
        throw new Error(res.error);
      }

      clearPreviewBlob();
      setAvatarUrl(res.avatarUrl ?? localPreview);
      setHasStoredAvatar(true);
      onNotify({ message: "Profile photo updated.", tone: "success" });
      router.refresh();
    } catch (err) {
      console.error("Avatar upload error:", err);
      clearPreviewBlob();
      setAvatarUrl(previousUrl);
      setHasStoredAvatar(previousStored);
      onNotify({
        message:
          err instanceof Error
            ? err.message
            : "Could not upload profile photo right now.",
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (busy || !hasStoredAvatar) return;
    setBusy(true);
    try {
      const res = await updateAvatarPathAction(null);
      if (!res.ok) {
        onNotify({ message: res.error, tone: "error" });
        return;
      }
      clearPreviewBlob();
      setAvatarUrl(null);
      setHasStoredAvatar(false);
      onNotify({ message: "Profile photo removed.", tone: "success" });
      router.refresh();
    } catch (err) {
      console.error("Avatar remove error:", err);
      onNotify({
        message: "Could not remove profile photo right now.",
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        aria-label={hasStoredAvatar ? "Change profile photo" : "Upload profile photo"}
        className={cn(
          "group relative h-16 w-16 shrink-0 rounded-full ring-2 ring-[var(--accent-secondary)]/35 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer",
          busy && "opacity-75 cursor-wait",
        )}
      >
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt={displayName ? `${displayName} profile photo` : "Profile photo"}
            className="h-full w-full rounded-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center rounded-full bg-sage-soft font-heading text-lg font-semibold text-sage-deep">
            {initials}
          </span>
        )}

        {/* Subtle camera badge */}
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-white bg-[var(--accent-primary)] text-white shadow-sm transition-transform duration-200 group-hover:scale-105"
        >
          {busy ? (
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/35 border-t-white" />
          ) : (
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3 w-3"
            >
              <path d="M3.5 6.8a1.8 1.8 0 0 1 1.8-1.8h1.3l1-1.5h4.8l1 1.5h1.3a1.8 1.8 0 0 1 1.8 1.8v7.4a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8V6.8Z" />
              <circle cx="10" cy="10.2" r="2.6" />
            </svg>
          )}
        </span>
      </button>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={handleFileChange}
      />

      <div className="flex min-w-0 flex-col gap-1">
        <p className="truncate font-heading text-lg font-medium leading-tight text-ink">
          {displayName || "TRCKR Member"}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="text-[11px] font-semibold text-[var(--accent-primary)] underline-offset-2 transition hover:underline disabled:opacity-50 cursor-pointer"
          >
            {busy ? "Uploading..." : hasStoredAvatar ? "Change photo" : "Upload photo"}
          </button>
          {hasStoredAvatar ? (
            <>
              <span aria-hidden="true" className="text-[10px] text-muted/60">
                ·
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={handleRemove}
                className="text-[11px] font-medium text-muted transition hover:text-danger disabled:opacity-50 cursor-pointer"
              >
                Remove
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
