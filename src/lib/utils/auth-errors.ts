export function mapAuthError(error: unknown): string {
  const rawMessage =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : typeof error === "object" &&
            error !== null &&
            "message" in error &&
            typeof (error as { message: unknown }).message === "string"
          ? (error as { message: string }).message
          : "";

  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes("invalid login credentials") ||
    normalized.includes("invalid_credentials") ||
    normalized.includes("wrong password")
  ) {
    return "Incorrect email or password. Please try again.";
  }
  if (
    normalized.includes("email not confirmed") ||
    normalized.includes("email_not_confirmed")
  ) {
    return "Please confirm your email address using the link we sent before signing in.";
  }
  if (
    normalized.includes("user already registered") ||
    normalized.includes("already exists") ||
    normalized.includes("email_exists")
  ) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (
    normalized.includes("password should be at least") ||
    normalized.includes("weak password") ||
    normalized.includes("weak_password")
  ) {
    return "Choose a stronger password (at least 8 characters).";
  }
  if (
    normalized.includes("expired") ||
    normalized.includes("otp_expired") ||
    normalized.includes("invalid token") ||
    normalized.includes("expired_link")
  ) {
    return "This link has expired or is invalid. Please request a new one.";
  }
  if (
    normalized.includes("rate limit") ||
    normalized.includes("too many requests") ||
    normalized.includes("over_email_send_rate_limit")
  ) {
    return "Too many attempts right now. Please wait a moment and try again.";
  }
  if (
    normalized.includes("failed to fetch") ||
    normalized.includes("networkerror") ||
    normalized.includes("network request failed") ||
    normalized.includes("fetch failed")
  ) {
    return "No connection right now. Check your internet and try again.";
  }
  if (normalized.includes("missing or invalid public supabase")) {
    return "Authentication is not configured yet. Please check your environment settings.";
  }
  if (normalized.includes("new password should be different")) {
    return "Choose a new password that is different from your current one.";
  }
  if (
    normalized.includes("provider is not enabled") ||
    normalized.includes("unsupported provider")
  ) {
    return "Google sign-in is not enabled in Supabase Auth yet. Sign in with email and password instead.";
  }

  const trimmed = rawMessage.trim();
  if (trimmed) {
    return trimmed.slice(0, 180);
  }

  return "Something went wrong. Please try again.";
}

export function mapAuthQueryMessage(
  key: string | null | undefined,
): { tone: "error" | "success"; text: string } | null {
  switch (key) {
    case "expired_link":
      return {
        tone: "error",
        text: "This link has expired or is invalid. Please request a new one.",
      };
    case "password_updated":
      return {
        tone: "success",
        text: "Your password has been updated. You can continue now.",
      };
    case "email_confirmed":
      return {
        tone: "success",
        text: "Email confirmed. Welcome to TRCKR.",
      };
    default:
      return null;
  }
}
