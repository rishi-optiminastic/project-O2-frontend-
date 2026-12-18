"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { AuthCard } from "@/components/portal/AuthCard";
import { Button } from "@/components/ui/Button";
import { Field, inputClass } from "@/components/portal/ui";
import { PasswordInput } from "@/components/portal/PasswordInput";
import { api, ApiError } from "@/lib/api";

const MIN_PASSWORD = 8;

const CHECKING = <AuthCard><p className="text-sm font-light text-secondary">Checking your link…</p></AuthCard>;

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={CHECKING}>
      <ResetPasswordForm />
    </Suspense>
  );
}

function ResetPasswordForm() {
  const { resetPassword } = useAuth();
  const token = useSearchParams().get("token");
  // The link's email once checked: null while checking, "" when the link is not usable.
  const [checkedEmail, setCheckedEmail] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) return;
    api
      .get<{ valid: boolean; email: string | null }>(`/auth/reset-password/${token}`)
      .then((r) => setCheckedEmail(r.valid && r.email ? r.email : ""))
      .catch(() => setCheckedEmail(""));
  }, [token]);

  const checked = !token || checkedEmail !== null;
  const email = token ? checkedEmail : "";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    if (password.length < MIN_PASSWORD) {
      setError(`Password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setLoading(true);
    try {
      await resetPassword(token, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not set the password. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard>
      {!checked ? (
        <p className="text-sm font-light text-secondary">Checking your link…</p>
      ) : !email ? (
        <>
          <h1 className="text-3xl font-extralight tracking-tight">Link unavailable</h1>
          <p className="mt-3 text-sm font-light text-secondary">
            This reset link is invalid, has expired or was already used. Ask for a new one.
          </p>
          <Link href="/portal/forgot-password">
            <Button size="lg" className="mt-8 w-full" magnetic={false}>
              Send a new link <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-extralight tracking-tight">Set a new password</h1>
          <p className="mt-2 text-sm font-light text-secondary">Choose a new password, then you&apos;re signed in.</p>
          <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-5">
            <Field label="Email">
              <input type="email" value={email ?? ""} disabled className={inputClass + " opacity-70"} />
            </Field>
            <Field label="New password">
              <PasswordInput
                required
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={`At least ${MIN_PASSWORD} characters`}
              />
            </Field>
            <Field label="Confirm new password">
              <PasswordInput
                required
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            {error && <p className="text-sm text-danger">⚠ {error}</p>}
            <Button type="submit" size="lg" className="mt-1 w-full" magnetic={false} disabled={loading}>
              {loading ? "Saving…" : "Save password and sign in"}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>
        </>
      )}
    </AuthCard>
  );
}
