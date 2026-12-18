"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AuthCard } from "@/components/portal/AuthCard";
import { Button } from "@/components/ui/Button";
import { Field, inputClass } from "@/components/portal/ui";
import { api, ApiError } from "@/lib/api";

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<AuthCard><p className="text-sm font-light text-secondary">Loading…</p></AuthCard>}>
      <ForgotPasswordForm />
    </Suspense>
  );
}

function ForgotPasswordForm() {
  // The sign-in page passes on the email already typed there.
  const [email, setEmail] = useState(useSearchParams().get("email") ?? "");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.post("/auth/forgot-password", { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send the email. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard>
      {sent ? (
        <>
          <h1 className="text-3xl font-extralight tracking-tight">Check your email</h1>
          <p className="mt-3 text-sm font-light text-secondary">
            If <span className="font-medium text-foreground">{email.trim()}</span> has an account, we&apos;ve sent a
            link to set a new password. It works once and expires in 30 minutes. Check spam if it doesn&apos;t arrive.
          </p>
          <Link href="/portal/login">
            <Button size="lg" className="mt-8 w-full" magnetic={false}>
              Back to sign in <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-extralight tracking-tight">Forgot password</h1>
          <p className="mt-2 text-sm font-light text-secondary">
            Enter your work email and we&apos;ll email you a link to set a new password.
          </p>
          <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-5">
            <Field label="Email">
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </Field>
            {error && <p className="text-sm text-danger">⚠ {error}</p>}
            <Button type="submit" size="lg" className="mt-1 w-full" magnetic={false} disabled={loading}>
              {loading ? "Sending…" : "Email me a reset link"}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>
          <Link
            href="/portal/login"
            className="mt-6 flex items-center justify-center gap-2 text-sm font-light text-secondary hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back to sign in
          </Link>
        </>
      )}
    </AuthCard>
  );
}
