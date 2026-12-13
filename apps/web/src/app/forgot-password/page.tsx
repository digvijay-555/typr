"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { forgotPasswordSchema } from "@neontype/shared";
import { AuthCard } from "@/components/AuthCard";
import { ApiError, apiFetch } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [devResetToken, setDevResetToken] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setDevResetToken(null);

    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid email address");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        devResetToken?: string;
      }>("/api/auth/forgot-password", {
        method: "POST",
        json: parsed.data,
      });
      setSuccessMessage(res.message);
      if (res.devResetToken) {
        setDevResetToken(res.devResetToken);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to request password reset");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard
      title="Reset your password"
      subtitle="Enter your account email to generate a single-use password reset link."
      footer={
        <span>
          Remembered your password?{" "}
          <Link href="/login" className="text-neon-cyan hover:underline">
            Back to sign in
          </Link>
        </span>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-sm border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger"
          >
            {error}
          </div>
        )}

        {successMessage && (
          <div className="space-y-2 rounded-sm border border-success/40 bg-success/10 px-3 py-2.5 text-sm text-success">
            <p>{successMessage}</p>
            {devResetToken && (
              <p className="font-mono text-xs text-text-primary">
                Local dev reset link:{" "}
                <Link
                  href={`/reset-password?token=${encodeURIComponent(devResetToken)}`}
                  className="text-neon-cyan underline"
                >
                  Continue to reset password
                </Link>
              </p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="email" className="block text-xs font-medium uppercase tracking-wider text-text-secondary">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="mt-1.5 w-full rounded-sm border border-border bg-surface-raised px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-neon-cyan"
            placeholder="racer@example.com"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-sm border border-neon-cyan/60 bg-neon-cyan/10 px-4 py-2.5 text-sm font-semibold text-neon-cyan transition-colors hover:bg-neon-cyan/20 disabled:opacity-50"
        >
          {submitting ? "Sending…" : "Send reset instructions"}
        </button>
      </form>
    </AuthCard>
  );
}
