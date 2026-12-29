"use client";

import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/data/supabase/client";
import { mapAuthError } from "@/lib/utils/auth-errors";
import {
  sanitizeRedirectPath,
  validateEmail,
  validatePassword,
} from "@/lib/validations/auth";
import { VideoLoginBackdrop } from "./video-login-backdrop";

export interface LoginCardProps {
  nextPath?: string;
  initialNotice?: { tone: "error" | "success"; text: string } | null;
  hasLocalVideo?: boolean;
}

const INPUT_CLASS =
  "h-11 w-full rounded-[10px] border border-white/15 bg-white/[0.06] px-3.5 text-sm text-white placeholder:text-white/40 outline-none transition-all duration-200 focus:border-[var(--accent-primary)] focus:bg-white/[0.09] focus:ring-2 focus:ring-[var(--accent-primary)]/25 disabled:cursor-not-allowed disabled:opacity-55";

function AlertCircleIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 shrink-0"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="h-4 w-4 animate-spin"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2.5"
        className="opacity-25"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LoginCard({
  nextPath,
  initialNotice,
  hasLocalVideo = false,
}: LoginCardProps) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(
    initialNotice?.tone === "error" ? initialNotice.text : null,
  );
  const [formSuccess, setFormSuccess] = useState<string | null>(
    initialNotice?.tone === "success" ? initialNotice.text : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const destination = sanitizeRedirectPath(nextPath, "/dashboard");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || googleLoading) return;

    const eErr = validateEmail(email);
    const pErr = validatePassword(password);
    setEmailError(eErr);
    setPasswordError(pErr);
    setFormError(null);
    setFormSuccess(null);

    if (eErr || pErr) return;

    setSubmitting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        console.error("[auth] signInWithPassword failed", {
          status: error.status ?? null,
          code: error.code ?? null,
          message: error.message,
        });
        setFormError(mapAuthError(error));
        return;
      }

      router.replace(destination);
      router.refresh();
    } catch (err) {
      console.error("[auth] sign-in exception", err);
      setFormError(mapAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (submitting || googleLoading) return;
    setFormError(null);
    setFormSuccess(null);
    setGoogleLoading(true);
    try {
      const supabase = createClient();
      const callbackUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl,
        },
      });
      if (error) {
        console.error("[auth] google oauth failed", {
          status: error.status ?? null,
          code: error.code ?? null,
          message: error.message,
        });
        setFormError(mapAuthError(error));
        setGoogleLoading(false);
      }
    } catch (err) {
      console.error("[auth] google oauth exception", err);
      setFormError(mapAuthError(err));
      setGoogleLoading(false);
    }
  };

  return (
    <VideoLoginBackdrop hasLocalVideo={hasLocalVideo}>
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-[400px] overflow-hidden rounded-[20px] border border-white/15 bg-[#0B0F10]/65 p-8 shadow-[0_24px_64px_rgba(0,0,0,0.55)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl"
      >
        {/* Header */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/55">
            2027 · PRODUCTIVE
          </span>
          <div className="inline-flex items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-br from-[#5F8D6E] to-[#3E624D] shadow-[0_6px_18px_rgba(0,0,0,0.35)] ring-1 ring-inset ring-white/20"
              aria-hidden="true"
            >
              <svg viewBox="0 0 64 64" fill="none" className="h-7 w-7">
                <path
                  d="M32 47V30"
                  stroke="#FFFFFF"
                  strokeWidth="4.2"
                  strokeLinecap="round"
                />
                <path
                  d="M32 32C23.5 32 18 26.8 18 18.8C26 18.8 32 24 32 32Z"
                  fill="#FFFFFF"
                />
                <path
                  d="M32 27.5C39.2 27.5 44.5 22.8 44.5 15.8C37.5 15.8 32 20.5 32 27.5Z"
                  fill="#E8F3EB"
                />
              </svg>
            </span>
            <h1 className="font-heading text-[40px] font-medium leading-[0.98] tracking-[-0.03em] text-white">
              trckr
            </h1>
          </div>
          <p className="mt-0.5 text-sm leading-relaxed text-white/65">
            Sign in to your workspace
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-6 flex flex-col gap-4">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[10px] border border-red-400/30 bg-red-500/12 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-red-200 backdrop-blur-md"
            >
              <span className="mt-0.5">
                <AlertCircleIcon />
              </span>
              <span>{formError}</span>
            </div>
          ) : null}
          {formSuccess ? (
            <div
              role="status"
              className="rounded-[10px] border border-emerald-400/30 bg-emerald-500/12 px-3.5 py-2.5 text-xs font-medium text-emerald-100 backdrop-blur-md"
            >
              {formSuccess}
            </div>
          ) : null}

          {/* Email */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="login-email"
              className="text-xs font-medium text-white/80"
            >
              Email address
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError(null);
              }}
              disabled={submitting || googleLoading}
              className={INPUT_CLASS}
              aria-invalid={Boolean(emailError)}
              required
            />
            {emailError ? (
              <p
                role="alert"
                className="inline-flex items-center gap-1.5 text-xs text-red-300"
              >
                <AlertCircleIcon />
                <span>{emailError}</span>
              </p>
            ) : null}
          </div>

          {/* Password */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="login-password"
              className="text-xs font-medium text-white/80"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError(null);
                }}
                disabled={submitting || googleLoading}
                className={`${INPUT_CLASS} pr-11`}
                aria-invalid={Boolean(passwordError)}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-white/55 transition hover:text-white cursor-pointer"
              >
                {showPassword ? (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
                    <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                    <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                    <line x1="2" y1="2" x2="22" y2="22" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
                    <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
            {passwordError ? (
              <p
                role="alert"
                className="inline-flex items-center gap-1.5 text-xs text-red-300"
              >
                <AlertCircleIcon />
                <span>{passwordError}</span>
              </p>
            ) : null}
          </div>

          {/* Utility Row */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <label className="inline-flex min-h-[36px] items-center gap-2 text-white/75 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-white/30 bg-white/10 accent-[var(--accent-primary)]"
              />
              <span>Remember me</span>
            </label>
            <Link
              href="/forgot-password"
              className="inline-flex min-h-[36px] items-center font-medium text-[#9BD5B8] transition hover:text-white hover:underline"
            >
              Forgot password?
            </Link>
          </div>

          {/* Primary CTA */}
          <motion.button
            type="submit"
            disabled={submitting || googleLoading}
            whileTap={prefersReduced ? undefined : { scale: 0.985 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--accent-primary)] px-5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_10px_24px_rgba(0,0,0,0.32)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            {submitting ? (
              <>
                <SpinnerIcon />
                <span>Signing in…</span>
              </>
            ) : (
              <span>Sign in</span>
            )}
          </motion.button>
        </form>

        {/* SSO / OAuth Divider */}
        <div className="my-5 flex items-center gap-3">
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
          <span className="text-[11px] font-medium tracking-wide text-white/50">
            or continue with
          </span>
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
        </div>

        {/* Google SSO Button */}
        <motion.button
          type="button"
          disabled={submitting || googleLoading}
          onClick={() => void handleGoogleSignIn()}
          whileHover={prefersReduced ? undefined : { y: -1 }}
          whileTap={prefersReduced ? undefined : { scale: 0.985 }}
          transition={{ type: "spring", stiffness: 280, damping: 24 }}
          className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-[10px] border border-white/15 bg-white/[0.06] px-5 text-sm font-medium text-white transition hover:border-white/25 hover:bg-white/[0.11] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
        >
          {googleLoading ? (
            <SpinnerIcon />
          ) : (
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62Z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
              />
            </svg>
          )}
          <span>{googleLoading ? "Connecting…" : "Continue with Google"}</span>
        </motion.button>

        {/* Footer & Trust Bar */}
        <div className="mt-6 flex flex-col items-center gap-3 text-center">
          <p className="text-xs text-white/65">
            Don&apos;t have an account?{" "}
            <Link
              href="/sign-up"
              className="font-semibold text-[#9BD5B8] transition hover:text-white hover:underline"
            >
              Create account
            </Link>
          </p>
          <div className="flex w-full items-center justify-center gap-1.5 border-t border-white/10 pt-3 text-[11px] text-white/45">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 shrink-0">
              <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            <span>SSO / OAuth ready · Encrypted session</span>
          </div>
        </div>
      </motion.div>
    </VideoLoginBackdrop>
  );
}
