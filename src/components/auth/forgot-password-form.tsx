"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/data/supabase/client";
import { mapAuthError } from "@/lib/utils/auth-errors";
import { validateEmail } from "@/lib/validations/auth";

export interface ForgotPasswordFormProps {
  initialError?: string | null;
}

export function ForgotPasswordForm({ initialError }: ForgotPasswordFormProps) {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(initialError ?? null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const eErr = validateEmail(email);
    setEmailError(eErr);
    setFormError(null);
    if (eErr) return;

    setSubmitting(true);
    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=/reset-password`;

      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo },
      );

      if (error) {
        setFormError(mapAuthError(error));
        return;
      }

      setSent(true);
    } catch (err) {
      setFormError(mapAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (sent) {
    return (
      <div role="status" className="flex flex-col gap-3 text-center">
        <h2 className="font-heading text-lg font-medium text-ink">
          Check your email
        </h2>
        <p className="text-sm text-muted">
          If an account exists for{" "}
          <span className="font-medium text-ink">{email.trim()}</span>, we sent
          a link to reset your password.
        </p>
      </div>
    );
  }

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

      <Input
        id="forgot-email"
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

      <Button type="submit" fullWidth loading={submitting}>
        {submitting ? "Sending link…" : "Send reset link"}
      </Button>
    </form>
  );
}
