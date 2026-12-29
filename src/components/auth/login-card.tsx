"use client";

import { Capacitor } from "@capacitor/core";
import { SocialLogin } from "@capgo/capacitor-social-login";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/data/supabase/client";
import { mapAuthError } from "@/lib/utils/auth-errors";
import {
  sanitizeRedirectPath,
  validateEmail,
  validatePassword,
  validatePasswordConfirm,
} from "@/lib/validations/auth";

export type AuthMode = "signin" | "signup" | "forgot";

export interface LoginCardProps {
  nextPath?: string;
  initialNotice?: { tone: "error" | "success"; text: string } | null;
  initialMode?: AuthMode;
  /** Kept optional for backwards compatibility with existing route callers. */
  hasLocalVideo?: boolean;
}

let socialLoginInitialized = false;

function isGoogleSignInCancelled(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const maybeErr = err as { code?: unknown; message?: unknown };
  if (maybeErr.code === "USER_CANCELLED") return true;
  if (typeof maybeErr.message === "string" && /cancel/i.test(maybeErr.message)) return true;
  return false;
}

const INPUT_CLASS =
  "h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all duration-200 focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-55";

function AlertCircleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function CheckCircleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function ShieldCheckIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20a8 8 0 0 1 16 0" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4 animate-spin">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" className="opacity-25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function PasswordToggleIcon({ shown }: { shown: boolean }) {
  return shown ? (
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
  );
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62Z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z" />
    </svg>
  );
}

function getPasswordStrength(value: string) {
  const hasMinLen = value.length >= 8;
  const hasNumber = /\d/.test(value);
  const hasUpper = /[A-Z]/.test(value);
  const score = (hasMinLen ? 1 : 0) + (hasNumber ? 1 : 0) + (hasUpper ? 1 : 0);
  const label = score <= 1 ? "Weak" : score === 2 ? "Fair" : "Strong";
  const barColor =
    score <= 1 ? "bg-rose-500" : score === 2 ? "bg-amber-500" : "bg-emerald-500";
  const textColor =
    score <= 1 ? "text-rose-600" : score === 2 ? "text-amber-600" : "text-emerald-600";
  return { hasMinLen, hasNumber, hasUpper, score, label, barColor, textColor };
}

export function LoginCard({
  nextPath,
  initialNotice,
  initialMode = "signin",
}: LoginCardProps) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(
    initialNotice?.tone === "error" ? initialNotice.text : null,
  );
  const [formSuccess, setFormSuccess] = useState<string | null>(
    initialNotice?.tone === "success" ? initialNotice.text : null,
  );
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);
  const [signupSentEmail, setSignupSentEmail] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const destination = sanitizeRedirectPath(nextPath, "/dashboard");
  const busy = isSubmitting || googleLoading;
  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const switchMode = (nextMode: AuthMode) => {
    if (busy) return;
    setMode(nextMode);
    setNameError(null);
    setEmailError(null);
    setPasswordError(null);
    setConfirmError(null);
    setFormError(null);
    setFormSuccess(null);
    setResetSentEmail(null);
    setSignupSentEmail(null);
    setShowPassword(false);
    setShowConfirm(false);
    if (nextMode !== "signup") {
      setConfirmPassword("");
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    setFormError(null);
    setFormSuccess(null);

    if (mode === "signin") {
      const eErr = validateEmail(email);
      const pErr = validatePassword(password);
      setEmailError(eErr);
      setPasswordError(pErr);
      if (eErr || pErr) return;

      setIsSubmitting(true);
      try {
        const supabase = createClient();
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          setFormError(mapAuthError(error));
          return;
        }
        router.replace(destination);
        router.refresh();
      } catch (err) {
        setFormError(mapAuthError(err));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === "signup") {
      const trimmedName = fullName.trim();
      const nErr = trimmedName.length < 2 ? "Please enter your full name." : null;
      const eErr = validateEmail(email);
      const pErr = validatePassword(password, { requireStrength: true });
      const cErr = validatePasswordConfirm(password, confirmPassword);
      setNameError(nErr);
      setEmailError(eErr);
      setPasswordError(pErr);
      setConfirmError(cErr);
      if (nErr || eErr || pErr || cErr) return;

      setIsSubmitting(true);
      try {
        const supabase = createClient();
        const emailRedirectTo = `${window.location.origin}/auth/callback?next=/dashboard`;
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo,
            data: {
              full_name: trimmedName,
              display_name: trimmedName,
            },
          },
        });
        if (error) {
          setFormError(mapAuthError(error));
          return;
        }
        if (data.session) {
          router.replace("/onboarding");
          router.refresh();
          return;
        }
        setSignupSentEmail(email.trim());
      } catch (err) {
        setFormError(mapAuthError(err));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // mode === "forgot"
    const eErr = validateEmail(email);
    setEmailError(eErr);
    if (eErr) return;

    setIsSubmitting(true);
    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });
      if (error) {
        setFormError(mapAuthError(error));
        return;
      }
      setResetSentEmail(email.trim());
    } catch (err) {
      setFormError(mapAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (busy) return;
    setFormError(null);
    setFormSuccess(null);
    setGoogleLoading(true);
    try {
      const supabase = createClient();

      if (Capacitor.isNativePlatform()) {
        const webClientId = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
        if (!webClientId) {
          setFormError("Native Google Sign-In is not configured yet.");
          setGoogleLoading(false);
          return;
        }

        if (!socialLoginInitialized) {
          await SocialLogin.initialize({
            google: {
              webClientId,
              mode: "online",
            },
          });
          socialLoginInitialized = true;
        }

        const res = await SocialLogin.login({
          provider: "google",
          options: {
            scopes: ["email", "profile"],
          },
        });

        const idToken = res.result.responseType === "online" ? res.result.idToken : null;
        if (!idToken) {
          setFormError("Google did not return an ID token. Please try again.");
          setGoogleLoading(false);
          return;
        }

        const { error } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token: idToken,
        });
        if (error) {
          setFormError(mapAuthError(error));
          setGoogleLoading(false);
          return;
        }

        router.replace(destination);
        router.refresh();
        return;
      }

      const callbackUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl,
        },
      });
      if (error) {
        setFormError(mapAuthError(error));
        setGoogleLoading(false);
      }
    } catch (err) {
      if (Capacitor.isNativePlatform() && isGoogleSignInCancelled(err)) {
        setFormError("Google sign-in was cancelled.");
      } else {
        setFormError(mapAuthError(err));
      }
      setGoogleLoading(false);
    }
  };

  const subtitle =
    mode === "signin"
      ? "Welcome back"
      : mode === "signup"
        ? "Create your Aura account"
        : "Reset your password";

  const motionProps = prefersReduced
    ? { initial: false as const, animate: { opacity: 1 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
        transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const },
      };

  return (
    <div className="grid min-h-[100dvh] w-full grid-cols-1 bg-white lg:grid-cols-[1.15fr_1fr]">
      {/* LEFT — Aura Brand Showcase Panel (desktop only, untouched) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-200/70 bg-gradient-to-br from-[#F4F8FD] via-[#F4F1FC] to-[#FBF2F7] px-12 py-12 lg:flex xl:px-16 xl:py-14">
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
          <circle cx="620" cy="390" r="260" fill="none" stroke="url(#aura-orbit-grad)" strokeWidth="1.2" />
          <circle cx="620" cy="390" r="360" fill="none" stroke="url(#aura-orbit-grad)" strokeWidth="1" strokeDasharray="6 8" />
          <ellipse cx="540" cy="420" rx="380" ry="180" transform="rotate(-24 540 420)" fill="none" stroke="url(#aura-orbit-grad)" strokeWidth="1.1" />
          <circle cx="386" cy="272" r="4" fill="#38BDF8" opacity="0.55" />
          <circle cx="496" cy="596" r="3.5" fill="#EC4899" opacity="0.5" />
          <circle cx="360" cy="400" r="3" fill="#8B5CF6" opacity="0.55" />
        </svg>

        <div className="relative z-10 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.png"
            alt="Aura"
            width={44}
            height={44}
            className="h-11 w-11 shrink-0 object-contain drop-shadow-[0_6px_16px_rgba(124,58,237,0.22)]"
          />
          <span className="font-heading text-xl font-semibold tracking-tight text-slate-900">
            Aura
          </span>
        </div>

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

        <div className="relative z-10 flex flex-col gap-3">
          <span aria-hidden="true" className="h-px w-28 bg-gradient-to-r from-cyan-400/70 via-violet-400/70 to-pink-400/70" />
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

      {/* RIGHT — Seamless In-Place Enterprise Auth Panel */}
      <main className="flex min-h-[100dvh] w-full flex-col justify-center bg-white px-6 py-10">
        <div className="mx-auto flex w-full max-w-sm flex-col">
          {/* Mobile-only Aura mark */}
          <div className="mb-4 flex lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.png"
              alt="Aura"
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 object-contain drop-shadow-[0_6px_16px_rgba(124,58,237,0.2)]"
            />
          </div>

          {/* Static wordmark + dynamic subtitle */}
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-[36px] font-semibold leading-tight tracking-[-0.025em] text-slate-900">
              Aura
            </h2>
            <p className="text-sm text-slate-500 transition-all duration-200">
              {subtitle}
            </p>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${mode}-${resetSentEmail ? "reset-sent" : ""}-${signupSentEmail ? "signup-sent" : ""}`}
              {...motionProps}
              className="mt-7"
            >
              {/* FORGOT PASSWORD SUCCESS STATE */}
              {mode === "forgot" && resetSentEmail ? (
                <div className="flex flex-col gap-5">
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-xs leading-relaxed text-emerald-800"
                  >
                    <span className="mt-0.5 text-emerald-600">
                      <CheckCircleIcon />
                    </span>
                    <span>
                      Check your inbox — we&apos;ve sent a password reset link to{" "}
                      <strong className="font-semibold text-emerald-950">
                        {resetSentEmail}
                      </strong>
                      .
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchMode("signin")}
                    className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 cursor-pointer"
                  >
                    Back to Sign in
                  </button>
                </div>
              ) : mode === "signup" && signupSentEmail ? (
                /* SIGN UP EMAIL VERIFICATION STATE */
                <div className="flex flex-col gap-5">
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-xs leading-relaxed text-emerald-800"
                  >
                    <span className="mt-0.5 text-emerald-600">
                      <CheckCircleIcon />
                    </span>
                    <span>
                      Account created! Check{" "}
                      <strong className="font-semibold text-emerald-950">
                        {signupSentEmail}
                      </strong>{" "}
                      to verify your email and start using Aura.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchMode("signin")}
                    className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 cursor-pointer"
                  >
                    Back to Sign in
                  </button>
                </div>
              ) : (
                <>
                  {mode === "forgot" ? (
                    <p className="mb-5 text-xs leading-relaxed text-slate-500">
                      Enter the email linked to your account and we&apos;ll send you a reset link.
                    </p>
                  ) : null}

                  <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
                    {/* FULL NAME (Sign Up only) */}
                    {mode === "signup" ? (
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="auth-name"
                          className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"
                        >
                          Full Name
                        </label>
                        <div className="relative">
                          <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                            <UserIcon />
                          </span>
                          <input
                            id="auth-name"
                            name="name"
                            type="text"
                            autoComplete="name"
                            placeholder="Your full name"
                            value={fullName}
                            onChange={(e) => {
                              setFullName(e.target.value);
                              if (nameError) setNameError(null);
                            }}
                            disabled={busy}
                            className={INPUT_CLASS}
                            aria-invalid={Boolean(nameError)}
                            required
                          />
                        </div>
                        {nameError ? (
                          <p role="alert" className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600">
                            <AlertCircleIcon />
                            <span>{nameError}</span>
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {/* EMAIL (All modes) */}
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="auth-email"
                        className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"
                      >
                        Email Address
                      </label>
                      <div className="relative">
                        <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                          <MailIcon />
                        </span>
                        <input
                          id="auth-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          placeholder="you@domain.com"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (emailError) setEmailError(null);
                          }}
                          disabled={busy}
                          className={INPUT_CLASS}
                          aria-invalid={Boolean(emailError)}
                          required
                        />
                      </div>
                      {emailError ? (
                        <p role="alert" className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600">
                          <AlertCircleIcon />
                          <span>{emailError}</span>
                        </p>
                      ) : null}
                    </div>

                    {/* PASSWORD (Sign In & Sign Up) */}
                    {mode !== "forgot" ? (
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="auth-password"
                          className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                            <LockIcon />
                          </span>
                          <input
                            id="auth-password"
                            name="password"
                            type={showPassword ? "text" : "password"}
                            autoComplete={mode === "signup" ? "new-password" : "current-password"}
                            placeholder={mode === "signup" ? "Create a password" : "Enter your password"}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (passwordError) setPasswordError(null);
                            }}
                            disabled={busy}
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
                            <PasswordToggleIcon shown={showPassword} />
                          </button>
                        </div>

                        {/* Live password strength meter (Sign Up only) */}
                        {mode === "signup" && password.length > 0 ? (
                          <div className="flex flex-col gap-1.5 pt-0.5">
                            <div className="flex items-center gap-1.5">
                              <div className="grid flex-1 grid-cols-3 gap-1">
                                {[1, 2, 3].map((step) => (
                                  <span
                                    key={step}
                                    className={`h-1 rounded-full transition-colors duration-200 ${
                                      strength.score >= step ? strength.barColor : "bg-slate-200"
                                    }`}
                                  />
                                ))}
                              </div>
                              <span className={`text-[10px] font-semibold ${strength.textColor}`}>
                                {strength.label}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500">
                              <span className={strength.hasMinLen ? "text-emerald-600 font-medium" : ""}>
                                {strength.hasMinLen ? "✓" : "○"} 8+ chars
                              </span>
                              <span className={strength.hasNumber ? "text-emerald-600 font-medium" : ""}>
                                {strength.hasNumber ? "✓" : "○"} number
                              </span>
                              <span className={strength.hasUpper ? "text-emerald-600 font-medium" : ""}>
                                {strength.hasUpper ? "✓" : "○"} uppercase
                              </span>
                            </div>
                          </div>
                        ) : null}

                        {passwordError ? (
                          <p role="alert" className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600">
                            <AlertCircleIcon />
                            <span>{passwordError}</span>
                          </p>
                        ) : null}

                        {mode === "signin" ? (
                          <div className="flex justify-end pt-0.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => switchMode("forgot")}
                              className="text-xs font-semibold text-indigo-600 transition hover:text-indigo-700 hover:underline cursor-pointer disabled:opacity-55"
                            >
                              Forgot Password?
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {/* CONFIRM PASSWORD (Sign Up only) */}
                    {mode === "signup" ? (
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="auth-confirm-password"
                          className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"
                        >
                          Confirm Password
                        </label>
                        <div className="relative">
                          <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                            <LockIcon />
                          </span>
                          <input
                            id="auth-confirm-password"
                            name="confirmPassword"
                            type={showConfirm ? "text" : "password"}
                            autoComplete="new-password"
                            placeholder="Re-enter your password"
                            value={confirmPassword}
                            onChange={(e) => {
                              setConfirmPassword(e.target.value);
                              if (confirmError) setConfirmError(null);
                            }}
                            disabled={busy}
                            className={`${INPUT_CLASS} pr-11`}
                            aria-invalid={
                              Boolean(confirmError) ||
                              (confirmPassword.length > 0 && confirmPassword !== password)
                            }
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirm((prev) => !prev)}
                            aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                            className="absolute right-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:text-slate-700 cursor-pointer"
                          >
                            <PasswordToggleIcon shown={showConfirm} />
                          </button>
                        </div>
                        {confirmError ? (
                          <p role="alert" className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600">
                            <AlertCircleIcon />
                            <span>{confirmError}</span>
                          </p>
                        ) : confirmPassword.length > 0 && confirmPassword !== password ? (
                          <p role="alert" className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600">
                            <AlertCircleIcon />
                            <span>Passwords do not match.</span>
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Global auth error / notice */}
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
                      disabled={busy}
                      whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                      transition={{ type: "spring", stiffness: 260, damping: 24 }}
                      className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#3B82F6] via-[#7C3AED] to-[#EC4899] px-5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(124,58,237,0.28)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <SpinnerIcon />
                          <span>
                            {mode === "signin"
                              ? "Signing in..."
                              : mode === "signup"
                                ? "Creating account..."
                                : "Sending link..."}
                          </span>
                        </>
                      ) : (
                        <span>
                          {mode === "signin"
                            ? "Continue"
                            : mode === "signup"
                              ? "Create Account"
                              : "Send Reset Link"}
                        </span>
                      )}
                    </motion.button>
                  </form>

                  {/* Social OAuth (Sign In & Sign Up) */}
                  {mode !== "forgot" ? (
                    <>
                      <div className="my-5 flex items-center gap-3">
                        <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                          OR
                        </span>
                        <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                      </div>

                      <motion.button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGoogleSignIn()}
                        whileHover={prefersReduced ? undefined : { y: -1 }}
                        whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                        transition={{ type: "spring", stiffness: 280, damping: 24 }}
                        className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-medium text-slate-800 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                      >
                        {googleLoading ? <SpinnerIcon /> : <GoogleIcon />}
                        <span>{googleLoading ? "Connecting..." : "Continue with Google"}</span>
                      </motion.button>
                    </>
                  ) : null}

                  {/* In-place mode switch footer */}
                  <div className="mt-6 flex flex-col items-center gap-2 text-center">
                    {mode === "signin" ? (
                      <p className="text-xs text-slate-500">
                        Don&apos;t have an account?{" "}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => switchMode("signup")}
                          className="font-semibold text-indigo-600 transition hover:text-indigo-700 hover:underline cursor-pointer disabled:opacity-55"
                        >
                          Create one
                        </button>
                      </p>
                    ) : mode === "signup" ? (
                      <>
                        <p className="text-xs text-slate-500">
                          Already have an account?{" "}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => switchMode("signin")}
                            className="font-semibold text-indigo-600 transition hover:text-indigo-700 hover:underline cursor-pointer disabled:opacity-55"
                          >
                            Sign in
                          </button>
                        </p>
                        <p className="text-[11px] leading-relaxed text-slate-400">
                          By continuing, you agree to Aura&apos;s Terms &amp; Privacy Policy.
                        </p>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => switchMode("signin")}
                        className="text-xs font-semibold text-indigo-600 transition hover:text-indigo-700 hover:underline cursor-pointer disabled:opacity-55"
                      >
                        ← Back to Sign in
                      </button>
                    )}
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Compact Security Trust Badge */}
          <div className="mt-7 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-[11px] text-slate-400">
            <ShieldCheckIcon />
            <span>Protected with encrypted authentication</span>
          </div>
        </div>
      </main>
    </div>
  );
}
