"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { resetPasswordSchema } from "@neontype/shared";
import { AuthCard } from "@/components/AuthCard";
import { ApiError, apiFetch } from "@/lib/api";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = resetPasswordSchema.safeParse({
      token,
      password,
      confirmPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your input and try again");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch<{ ok: boolean }>("/api/auth/reset-password", {
        method: "POST",
        json: parsed.data,
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Password reset failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard
      title="Set a new password"
      subtitle="Choose a strong new password for your Typr account."
      footer={
        <span>
          <Link href="/login" className="text-neon-cyan hover:underline">
            Return to sign in
          </Link>
        </span>
      }
    >
      {done ? (
        <div className="space-y-4">
          <div className="rounded-sm border border-success/40 bg-success/10 px-3 py-3 text-sm text-success">
            Your password has been updated and active sessions have been signed out.
          </div>
          <Link
            href="/login"
            className="block w-full rounded-sm border border-neon-cyan/60 bg-neon-cyan/10 px-4 py-2.5 text-center text-sm font-semibold text-neon-cyan hover:bg-neon-cyan/20"
          >
            Sign in with new password
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error && (
            <div
              role="alert"
              className="rounded-sm border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="token" className="block text-xs font-medium uppercase tracking-wider text-text-secondary">
              Reset token
            </label>
            <input
              id="token"
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
              className="mt-1.5 w-full rounded-sm border border-border bg-surface-raised px-3 py-2 font-mono text-xs text-text-primary placeholder:text-text-muted focus:border-neon-cyan"
              placeholder="Paste reset token"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-medium uppercase tracking-wider text-text-secondary">
              New password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="mt-1.5 w-full rounded-sm border border-border bg-surface-raised px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-neon-cyan"
              placeholder="Minimum 8 characters"
            />
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-xs font-medium uppercase tracking-wider text-text-secondary">
              Confirm new password
            </label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className="mt-1.5 w-full rounded-sm border border-border bg-surface-raised px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-neon-cyan"
              placeholder="Re-enter password"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-sm border border-neon-cyan/60 bg-neon-cyan/10 px-4 py-2.5 text-sm font-semibold text-neon-cyan transition-colors hover:bg-neon-cyan/20 disabled:opacity-50"
          >
            {submitting ? "Updating…" : "Update password"}
          </button>
        </form>
      )}
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-bg font-mono text-xs text-text-muted">
          Loading…
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
