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

export interface LoginCardProps {
  nextPath?: string;
  initialNotice?: { tone: "error" | "success"; text: string } | null;
  /** Kept optional for backwards compatibility with existing route callers. */
  hasLocalVideo?: boolean;
}

const INPUT_CLASS =
  "h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all duration-200 focus:border-violet-500 focus:bg-white focus:ring-4 focus:ring-violet-500/12 disabled:cursor-not-allowed disabled:opacity-55";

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

function MailIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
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
}: LoginCardProps) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
    <div className="grid min-h-[100dvh] w-full grid-cols-1 bg-white lg:grid-cols-[1.15fr_1fr]">
      {/* LEFT — Aura Brand Showcase Panel (desktop only) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-200/70 bg-gradient-to-br from-[#F4F8FD] via-[#F4F1FC] to-[#FBF2F7] px-12 py-12 lg:flex xl:px-16 xl:py-14">
        {/* Soft diffused ambient radial glows matching Aura ribbon palette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-cyan-300/28 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-8%] top-[28%] h-[420px] w-[420px] rounded-full bg-violet-400/22 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-[20%] h-80 w-80 rounded-full bg-pink-300/26 blur-3xl"
        />

        {/* Delicate orbital geometric line art */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 800"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
        >
          <defs>
            <linearGradient id="aura-orbit-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.28" />
              <stop offset="52%" stopColor="#8B5CF6" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#EC4899" stopOpacity="0.26" />
            </linearGradient>
          </defs>
          <circle
            cx="620"
            cy="390"
            r="260"
            fill="none"
            stroke="url(#aura-orbit-grad)"
            strokeWidth="1.2"
          />
          <circle
            cx="620"
            cy="390"
            r="360"
            fill="none"
            stroke="url(#aura-orbit-grad)"
            strokeWidth="1"
            strokeDasharray="6 8"
          />
          <ellipse
            cx="540"
            cy="420"
            rx="380"
            ry="180"
            transform="rotate(-24 540 420)"
            fill="none"
            stroke="url(#aura-orbit-grad)"
            strokeWidth="1.1"
          />
          <circle cx="386" cy="272" r="4" fill="#38BDF8" opacity="0.55" />
          <circle cx="496" cy="596" r="3.5" fill="#EC4899" opacity="0.5" />
          <circle cx="360" cy="400" r="3" fill="#8B5CF6" opacity="0.55" />
        </svg>

        {/* Top-left Aura emblem */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-white/85 shadow-[0_10px_28px_rgba(124,58,237,0.16)] ring-1 ring-slate-200/80 backdrop-blur-md">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-br from-cyan-400/20 via-violet-500/20 to-pink-400/20 blur-md"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.png"
              alt="Aura"
              width={34}
              height={34}
              className="relative h-[34px] w-[34px] object-contain"
            />
          </div>
          <span className="font-heading text-xl font-semibold tracking-tight text-slate-900">
            Aura
          </span>
        </div>

        {/* Center editorial headline */}
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 my-auto flex max-w-lg flex-col gap-5 py-12"
        >
          <h1 className="font-heading text-[44px] font-medium leading-[1.08] tracking-[-0.025em] text-slate-900 xl:text-[52px]">
            <span className="block">Shape Your Entire Year</span>
            <span className="mt-1 block bg-gradient-to-r from-[#2563EB] via-[#7C3AED] to-[#DB2777] bg-clip-text text-transparent">
              From One Quiet Space
            </span>
          </h1>
          <p className="max-w-md text-[15px] leading-relaxed text-slate-600">
            Habits, Tasks, Goals, Health and your 3D Year Garden in one calm, intelligent system.
          </p>
        </motion.div>

        {/* Bottom-left footer */}
        <div className="relative z-10 flex flex-col gap-3">
          <span
            aria-hidden="true"
            className="h-px w-28 bg-gradient-to-r from-cyan-400/70 via-violet-400/70 to-pink-400/70"
          />
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">
              Personal Life OS
            </span>
            <span className="text-xs font-medium text-slate-600">
              Habits · Goals · Health · Year Garden
            </span>
          </div>
        </div>
      </aside>

      {/* RIGHT — Clean Minimal Auth Form Panel */}
      <main className="flex min-h-[100dvh] w-full flex-col justify-center bg-white px-6 py-12">
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto w-full max-w-sm"
        >
          {/* Mobile-only Aura mark */}
          <div className="mb-5 flex lg:hidden">
            <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 shadow-[0_6px_20px_rgba(124,58,237,0.12)] ring-1 ring-slate-200/80">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.png"
                alt="Aura"
                width={34}
                height={34}
                className="h-[34px] w-[34px] object-contain"
              />
            </div>
          </div>

          {/* Wordmark & subtitle */}
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-[36px] font-semibold leading-tight tracking-[-0.025em] text-slate-900">
              Aura
            </h2>
            <p className="text-sm text-slate-500">Welcome back</p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-8 flex flex-col gap-4">
            {/* Email */}
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-email"
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"
              >
                Email address
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <MailIcon />
                </span>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@domain.com"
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
              </div>
              {emailError ? (
                <p
                  role="alert"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600"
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
                className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"
              >
                Password
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <LockIcon />
                </span>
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
                  className="absolute right-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:text-slate-700 cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircleIcon />
                  <span>{passwordError}</span>
                </p>
              ) : null}
              <div className="flex justify-end pt-0.5">
                <Link
                  href="/forgot-password"
                  className="text-xs font-semibold text-violet-600 transition hover:text-violet-700 hover:underline"
                >
                  Forgot Password?
                </Link>
              </div>
            </div>

            {formError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-rose-700"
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
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
              >
                {formSuccess}
              </div>
            ) : null}

            {/* Primary CTA */}
            <motion.button
              type="submit"
              disabled={submitting || googleLoading}
              whileTap={prefersReduced ? undefined : { scale: 0.985 }}
              transition={{ type: "spring", stiffness: 260, damping: 24 }}
              className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#3B82F6] via-[#7C3AED] to-[#EC4899] px-5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(124,58,237,0.28)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <SpinnerIcon />
                  <span>Signing in…</span>
                </>
              ) : (
                <span>Continue</span>
              )}
            </motion.button>
          </form>

          {/* Divider */}
          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              OR
            </span>
            <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
          </div>

          {/* Google OAuth button */}
          <motion.button
            type="button"
            disabled={submitting || googleLoading}
            onClick={() => void handleGoogleSignIn()}
            whileHover={prefersReduced ? undefined : { y: -1 }}
            whileTap={prefersReduced ? undefined : { scale: 0.985 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-medium text-slate-800 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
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

          {/* Footer link */}
          <p className="mt-7 text-center text-xs text-slate-500">
            Don&apos;t have an account?{" "}
            <Link
              href="/sign-up"
              className="font-semibold text-violet-600 transition hover:text-violet-700 hover:underline"
            >
              Create one
            </Link>
          </p>
        </motion.div>
      </main>
    </div>
  );
}
