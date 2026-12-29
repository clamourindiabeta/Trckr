export interface SupabasePublicEnv {
  url: string;
  anonKey: string;
}

export type SupabaseEnvResult =
  | { configured: true; env: SupabasePublicEnv }
  | { configured: false; missing: ReadonlyArray<"NEXT_PUBLIC_SUPABASE_URL" | "NEXT_PUBLIC_SUPABASE_ANON_KEY"> };

function readNonEmpty(value: string | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function readSupabasePublicEnv(
  source: Record<string, string | undefined> = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
): SupabaseEnvResult {
  const url = readNonEmpty(source.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey = readNonEmpty(source.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  const missing: Array<"NEXT_PUBLIC_SUPABASE_URL" | "NEXT_PUBLIC_SUPABASE_ANON_KEY"> = [];
  if (!url || !isValidHttpUrl(url)) {
    missing.push("NEXT_PUBLIC_SUPABASE_URL");
  }
  if (!anonKey) {
    missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }

  if (missing.length > 0 || !url || !anonKey) {
    return { configured: false, missing };
  }

  return {
    configured: true,
    env: { url, anonKey },
  };
}

export function getSupabasePublicEnv(): SupabasePublicEnv {
  const result = readSupabasePublicEnv();
  if (!result.configured) {
    throw new Error(
      `Missing or invalid public Supabase environment variables: ${result.missing.join(", ")}`,
    );
  }
  return result.env;
}

/**
 * Safely reads the optional public VAPID key (never reads or exposes private VAPID keys).
 */
export function readVapidPublicKey(
  source: Record<string, string | undefined> = {
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
  },
): string | null {
  return readNonEmpty(source.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
}
