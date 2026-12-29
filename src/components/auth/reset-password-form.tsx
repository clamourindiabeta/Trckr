"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/data/supabase/client";
import { mapAuthError } from "@/lib/utils/auth-errors";
import { validatePassword, validatePasswordConfirm } from "@/lib/validations/auth";

export function ResetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const pErr = validatePassword(password, { requireStrength: true });
    const cErr = validatePasswordConfirm(password, confirmPassword);
    setPasswordError(pErr);
    setConfirmError(cErr);
    setFormError(null);
    if (pErr || cErr) return;

    setSubmitting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setFormError(mapAuthError(error));
        return;
      }
      router.replace("/dashboard?message=password_updated");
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

      <Input
        id="reset-password"
        name="password"
        type="password"
        label="New password"
        autoComplete="new-password"
        hint="At least 8 characters."
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          if (passwordError) setPasswordError(null);
        }}
        error={passwordError ?? undefined}
        disabled={submitting}
        required
      />

      <Input
        id="reset-confirm"
        name="confirmPassword"
        type="password"
        label="Confirm new password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={(e) => {
          setConfirmPassword(e.target.value);
          if (confirmError) setConfirmError(null);
        }}
        error={confirmError ?? undefined}
        disabled={submitting}
        required
      />

      <Button type="submit" fullWidth loading={submitting}>
        {submitting ? "Updating password…" : "Update password"}
      </Button>
    </form>
  );
}
