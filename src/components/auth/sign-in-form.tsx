"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/data/supabase/client";
import { mapAuthError } from "@/lib/utils/auth-errors";
import { sanitizeRedirectPath, validateEmail, validatePassword } from "@/lib/validations/auth";

export interface SignInFormProps {
  nextPath?: string;
  initialNotice?: { tone: "error" | "success"; text: string } | null;
}

export function SignInForm({ nextPath, initialNotice }: SignInFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(
    initialNotice?.tone === "error" ? initialNotice.text : null,
  );
  const [formSuccess, setFormSuccess] = useState<string | null>(
    initialNotice?.tone === "success" ? initialNotice.text : null,
  );
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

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
        setFormError(mapAuthError(error));
        return;
      }

      const destination = sanitizeRedirectPath(nextPath, "/dashboard");
      router.replace(destination);
      router.refresh();
    } catch (err) {
      setFormError(mapAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {formError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
        >
          {formError}
        </div>
      ) : null}
      {formSuccess ? (
        <div
          role="status"
          className="rounded-[var(--radius-input)] border border-sage/30 bg-success-bg px-3.5 py-2.5 text-sm text-ink"
        >
          {formSuccess}
        </div>
      ) : null}

      <Input
        id="sign-in-email"
        name="email"
        type="email"
        label="Email"
        autoComplete="email"
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (emailError) setEmailError(null);
        }}
        error={emailError ?? undefined}
        disabled={submitting}
        required
      />

      <Input
        id="sign-in-password"
        name="password"
        type="password"
        label="Password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          if (passwordError) setPasswordError(null);
        }}
        error={passwordError ?? undefined}
        disabled={submitting}
        required
      />

      <div className="flex justify-end">
        <Link
          href="/forgot-password"
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-sage-deep hover:underline"
        >
          Forgot password?
        </Link>
      </div>

      <Button type="submit" fullWidth loading={submitting}>
        {submitting ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
