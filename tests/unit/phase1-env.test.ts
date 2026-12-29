import { describe, expect, it } from "vitest";
import { readSupabasePublicEnv } from "@/config/env";

describe("readSupabasePublicEnv", () => {
  it("reports missing configuration when both variables are absent", () => {
    const result = readSupabasePublicEnv({});
    expect(result).toEqual({
      configured: false,
      missing: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    });
  });

  it("reports missing configuration for blank values", () => {
    const result = readSupabasePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "   ",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
    });
    expect(result).toEqual({
      configured: false,
      missing: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
    });
  });

  it("rejects non-HTTP URLs", () => {
    const result = readSupabasePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "ftp://example.invalid",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-anon-placeholder",
    });
    expect(result).toEqual({
      configured: false,
      missing: ["NEXT_PUBLIC_SUPABASE_URL"],
    });
  });

  it("returns trimmed public values when valid", () => {
    const result = readSupabasePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "  https://example.supabase.co  ",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "  public-anon-placeholder  ",
    });
    expect(result).toEqual({
      configured: true,
      env: {
        url: "https://example.supabase.co",
        anonKey: "public-anon-placeholder",
      },
    });
  });

  it("ignores any non-public secret keys passed in the source object", () => {
    const result = readSupabasePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-anon-placeholder",
      SUPABASE_SERVICE_ROLE_KEY: "must-not-be-returned",
    });
    expect(result.configured).toBe(true);
    if (result.configured) {
      expect(Object.keys(result.env).sort()).toEqual(["anonKey", "url"]);
    }
  });
});
