import { readSupabasePublicEnv } from "@/config/env";
import { createClient } from "@/lib/data/supabase/server";

export type SupabaseReachability =
  | "reachable"
  | "unreachable"
  | "missing configuration";

export type AuthSessionState = "signed in" | "signed out";

export interface SystemStatus {
  supabase: SupabaseReachability;
  auth: AuthSessionState;
}

export async function checkSystemStatus(): Promise<SystemStatus> {
  const envResult = readSupabasePublicEnv();
  if (!envResult.configured) {
    return {
      supabase: "missing configuration",
      auth: "signed out",
    };
  }

  try {
    const authHealthUrl = `${envResult.env.url.replace(/\/$/, "")}/auth/v1/health`;
    const healthResponse = await fetch(authHealthUrl, {
      method: "GET",
      headers: {
        apikey: envResult.env.anonKey,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    const reachable: SupabaseReachability = healthResponse.ok
      ? "reachable"
      : "unreachable";

    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();

    return {
      supabase: reachable,
      auth: !error && data.user ? "signed in" : "signed out",
    };
  } catch {
    return {
      supabase: "unreachable",
      auth: "signed out",
    };
  }
}
