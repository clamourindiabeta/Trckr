import { describe, expect, it } from "vitest";
import { mapAuthError, mapAuthQueryMessage } from "@/lib/utils/auth-errors";
import {
  sanitizeRedirectPath,
  validateEmail,
  validatePassword,
  validatePasswordConfirm,
} from "@/lib/validations/auth";

describe("auth validation", () => {
  it("validates email addresses", () => {
    expect(validateEmail("")).toBeTruthy();
    expect(validateEmail("not-an-email")).toBeTruthy();
    expect(validateEmail("user@example.com")).toBeNull();
  });

  it("validates password presence and minimum length when required", () => {
    expect(validatePassword("")).toBeTruthy();
    expect(validatePassword("short")).toBeNull();
    expect(validatePassword("short", { requireStrength: true })).toBeTruthy();
    expect(validatePassword("strongpass", { requireStrength: true })).toBeNull();
  });

  it("validates password confirmation matches", () => {
    expect(validatePasswordConfirm("strongpass", "")).toBeTruthy();
    expect(validatePasswordConfirm("strongpass", "different")).toBeTruthy();
    expect(validatePasswordConfirm("strongpass", "strongpass")).toBeNull();
  });

  it("blocks open-redirect targets and allows safe internal paths", () => {
    expect(sanitizeRedirectPath("/dashboard")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/reset-password")).toBe("/reset-password");
    expect(sanitizeRedirectPath("/settings?tab=profile")).toBe("/settings?tab=profile");
    expect(sanitizeRedirectPath("https://evil.example")).toBe("/dashboard");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/\\evil")).toBe("/dashboard");
    expect(sanitizeRedirectPath(undefined)).toBe("/dashboard");
  });
});

describe("auth error mapping", () => {
  it("maps known Supabase errors to clear user messages", () => {
    expect(mapAuthError("Invalid login credentials")).toMatch(/incorrect/i);
    expect(mapAuthError("Email not confirmed")).toMatch(/confirm your email/i);
    expect(mapAuthError("Password should be at least 6 characters")).toMatch(/stronger password/i);
    expect(mapAuthError("Token has expired")).toMatch(/expired/i);
    expect(mapAuthError("Too many requests")).toMatch(/too many attempts/i);
    expect(mapAuthError("Failed to fetch")).toMatch(/no connection/i);
  });

  it("maps auth callback query parameters cleanly", () => {
    expect(mapAuthQueryMessage("expired_link")?.tone).toBe("error");
    expect(mapAuthQueryMessage("password_updated")?.tone).toBe("success");
    expect(mapAuthQueryMessage("unknown_key")).toBeNull();
  });
});
