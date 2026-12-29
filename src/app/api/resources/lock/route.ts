import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import {
  hashFolderPassword,
  parseStoredFolderLocks,
  validateFolderPasscode,
  verifyFolderPassword,
} from "@/lib/resources/folder-lock";
import { isValidUuid } from "@/lib/validations/habit";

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
    action?: unknown;
    folderId?: unknown;
    password?: unknown;
    currentPassword?: unknown;
    verifiedCredentialId?: unknown;
    faceLockEnabled?: unknown;
    webauthnCredentialId?: unknown;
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

  const action = body.action;
  if (action !== "set" && action !== "change" && action !== "remove") {
    return NextResponse.json({ error: "Invalid lock action." }, { status: 400 });
  }

  // Verify the folder belongs to the authenticated user.
  const { data: folder } = await supabase
    .from("resource_folders")
    .select("id")
    .eq("id", folderId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!folder) {
    return NextResponse.json({ error: "Folder not found." }, { status: 404 });
  }

  const { data: profileRow, error: profileErr } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileErr) {
    return NextResponse.json({ error: "Could not load settings." }, { status: 500 });
  }

  const baseColours =
    profileRow?.custom_colours &&
    typeof profileRow.custom_colours === "object" &&
    !Array.isArray(profileRow.custom_colours)
      ? (profileRow.custom_colours as Record<string, unknown>)
      : {};

  const locks = parseStoredFolderLocks(baseColours.resource_folder_locks);
  const existing = locks[folderId];

  const verifyCurrent = (): boolean => {
    if (!existing) return true;
    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    if (currentPassword && verifyFolderPassword(currentPassword, existing.salt, existing.passwordHash)) {
      return true;
    }
    const credId =
      typeof body.verifiedCredentialId === "string" ? body.verifiedCredentialId : "";
    if (
      existing.faceLockEnabled &&
      existing.webauthnCredentialId &&
      credId &&
      credId === existing.webauthnCredentialId
    ) {
      return true;
    }
    return false;
  };

  if (action === "remove") {
    if (!existing) {
      return NextResponse.json({ ok: true, removed: true });
    }
    if (!verifyCurrent()) {
      return NextResponse.json(
        { error: "Verify your current passcode or Face Lock first." },
        { status: 403 },
      );
    }
    delete locks[folderId];
    const { error: saveErr } = await supabase
      .from("profiles")
      .update({
        custom_colours: {
          ...baseColours,
          resource_folder_locks: locks,
        },
      })
      .eq("user_id", user.id);

    if (saveErr) {
      return NextResponse.json({ error: "Could not remove folder lock." }, { status: 500 });
    }
    revalidatePath("/resources");
    return NextResponse.json({ ok: true, removed: true });
  }

  if (action === "change" && existing && !verifyCurrent()) {
    return NextResponse.json(
      { error: "Current passcode or Face Lock did not match." },
      { status: 403 },
    );
  }

  const password = typeof body.password === "string" ? body.password : "";
  const passErr = validateFolderPasscode(password);
  if (passErr) {
    return NextResponse.json({ error: passErr }, { status: 400 });
  }

  const { passwordHash, salt } = hashFolderPassword(password);
  const faceLockEnabled = Boolean(body.faceLockEnabled);
  const webauthnCredentialId =
    faceLockEnabled &&
    typeof body.webauthnCredentialId === "string" &&
    body.webauthnCredentialId.trim()
      ? body.webauthnCredentialId.trim().slice(0, 512)
      : existing?.webauthnCredentialId ?? null;

  locks[folderId] = {
    isLocked: true,
    passwordHash,
    salt,
    faceLockEnabled: faceLockEnabled && Boolean(webauthnCredentialId),
    webauthnCredentialId: faceLockEnabled ? webauthnCredentialId : null,
    failedAttempts: 0,
    lockedUntil: null,
    updatedAt: new Date().toISOString(),
  };

  const { error: saveErr } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...baseColours,
        resource_folder_locks: locks,
      },
    })
    .eq("user_id", user.id);

  if (saveErr) {
    return NextResponse.json({ error: "Could not save folder lock." }, { status: 500 });
  }

  revalidatePath("/resources");
  return NextResponse.json({
    ok: true,
    lock: {
      isLocked: true,
      faceLockEnabled: locks[folderId]!.faceLockEnabled,
      webauthnCredentialId: locks[folderId]!.webauthnCredentialId,
      lockedUntil: null,
    },
  });
}
