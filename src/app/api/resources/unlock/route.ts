import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import {
  FOLDER_LOCK_AUTO_RELOCK_MS,
  applyFailedUnlockAttempt,
  isCooldownActive,
  parseStoredFolderLocks,
  verifyFolderPassword,
} from "@/lib/resources/folder-lock";
import { isValidUuid } from "@/lib/validations/habit";
import {
  RESOURCE_FILE_SELECT_COLUMNS,
  type ResourceFile,
  type ResourceFileKind,
  type ResourceFileWithKind,
} from "@/types/resources";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: {
    folderId?: unknown;
    password?: unknown;
    credentialId?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const folderId = typeof body.folderId === "string" ? body.folderId : "";
  if (!isValidUuid(folderId)) {
    return NextResponse.json({ error: "Folder not found." }, { status: 400 });
  }

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const baseColours =
    profileRow?.custom_colours &&
    typeof profileRow.custom_colours === "object" &&
    !Array.isArray(profileRow.custom_colours)
      ? (profileRow.custom_colours as Record<string, unknown>)
      : {};

  const locks = parseStoredFolderLocks(baseColours.resource_folder_locks);
  const lockRec = locks[folderId];

  if (!lockRec || !lockRec.isLocked) {
    return NextResponse.json({ error: "This folder is not locked." }, { status: 400 });
  }

  const cooldown = isCooldownActive(lockRec.lockedUntil);
  if (cooldown.active) {
    return NextResponse.json(
      {
        error: `Too many attempts. Try again in ${cooldown.remainingSeconds}s.`,
        cooldownSeconds: cooldown.remainingSeconds,
      },
      { status: 429 },
    );
  }

  const password = typeof body.password === "string" ? body.password : "";
  const credentialId = typeof body.credentialId === "string" ? body.credentialId : "";

  const verifiedByPassword =
    Boolean(password) && verifyFolderPassword(password, lockRec.salt, lockRec.passwordHash);
  const verifiedByFace =
    Boolean(credentialId) &&
    lockRec.faceLockEnabled &&
    Boolean(lockRec.webauthnCredentialId) &&
    credentialId === lockRec.webauthnCredentialId;

  if (!verifiedByPassword && !verifiedByFace) {
    const failed = applyFailedUnlockAttempt(lockRec);
    locks[folderId] = failed.updated;
    await supabase
      .from("profiles")
      .update({
        custom_colours: {
          ...baseColours,
          resource_folder_locks: locks,
        },
      })
      .eq("user_id", user.id);

    if (failed.cooldownSeconds > 0) {
      return NextResponse.json(
        {
          error: `Too many wrong attempts. Locked for ${failed.cooldownSeconds}s.`,
          cooldownSeconds: failed.cooldownSeconds,
        },
        { status: 429 },
      );
    }

    const remaining = Math.max(0, 5 - failed.updated.failedAttempts);
    return NextResponse.json(
      {
        error: `Incorrect passcode. ${remaining} ${remaining === 1 ? "attempt" : "attempts"} left.`,
      },
      { status: 403 },
    );
  }

  // Reset failed attempt counter on successful unlock.
  if (lockRec.failedAttempts > 0 || lockRec.lockedUntil) {
    locks[folderId] = {
      ...lockRec,
      failedAttempts: 0,
      lockedUntil: null,
    };
    await supabase
      .from("profiles")
      .update({
        custom_colours: {
          ...baseColours,
          resource_folder_locks: locks,
        },
      })
      .eq("user_id", user.id);
  }

  // Return folder contents directly only after server-side verification.
  const [typesRes, filesRes] = await Promise.all([
    supabase.from("resource_file_types").select("extension,kind"),
    supabase
      .from("resource_files")
      .select(RESOURCE_FILE_SELECT_COLUMNS)
      .eq("user_id", user.id)
      .eq("folder_id", folderId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false }),
  ]);

  const kindByExtension = new Map<string, ResourceFileKind>();
  if (!typesRes.error && typesRes.data) {
    for (const row of typesRes.data as unknown as Array<{ extension: string; kind: ResourceFileKind }>) {
      kindByExtension.set(row.extension.toLowerCase(), row.kind);
    }
  }

  const files: ResourceFileWithKind[] = (
    (filesRes.data as unknown as ResourceFile[]) ?? []
  ).map((f) => ({
    ...f,
    size_bytes: Number(f.size_bytes),
    tags: Array.isArray(f.tags) ? f.tags : [],
    kind: kindByExtension.get(f.extension.toLowerCase()) ?? "other",
  }));

  return NextResponse.json({
    ok: true,
    unlockedFolderId: folderId,
    expiresAt: new Date(Date.now() + FOLDER_LOCK_AUTO_RELOCK_MS).toISOString(),
    files,
  });
}
