"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sanitizeNextPath } from "@/lib/auth-helpers";
import { authClient } from "@/server/auth/client";

function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"), "/app");
  const resetSuccess = searchParams.get("reset") === "success";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const result = await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(result.error.message ?? "Invalid email or password.");
        return;
      }
      if ((result.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
        setRequiresTwoFactor(true);
        setTwoFactorCode("");
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Unable to sign in right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTwoFactorSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const code = twoFactorCode.trim();
      const result = useBackupCode
        ? await authClient.twoFactor.verifyBackupCode({ code })
        : await authClient.twoFactor.verifyTotp({ code });
      if (result.error) {
        setError(result.error.message ?? "Invalid verification code.");
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Unable to verify code right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (requiresTwoFactor) {
    return (
      <Card>
        <CardHeader className="border-b border-[var(--q-border-subtle)] pb-4">
          <CardTitle className="text-xl">Two-Factor Verification</CardTitle>
          <CardDescription>
            {useBackupCode
              ? "Enter one of your single-use backup codes."
              : "Enter the 6-digit code from your authenticator app."}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
            {error ? <Alert variant="destructive">{error}</Alert> : null}
            <div className="space-y-1.5">
              <Label htmlFor="two-factor-code">
                {useBackupCode ? "Backup Code" : "Authenticator Code"}
              </Label>
              <Input
                id="two-factor-code"
                type="text"
                inputMode={useBackupCode ? "text" : "numeric"}
                autoComplete="one-time-code"
                required
                placeholder={useBackupCode ? "xxxx-xxxx" : "000000"}
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Verifying..." : "Verify & Sign In"}
            </Button>
            <div className="flex items-center justify-between text-sm text-[var(--q-ink-muted)]">
              <button
                type="button"
                className="font-semibold text-[var(--q-accent)] hover:underline"
                onClick={() => {
                  setUseBackupCode((prev) => !prev);
                  setTwoFactorCode("");
                  setError(null);
                }}
              >
                {useBackupCode ? "Use authenticator code" : "Use a backup code"}
              </button>
              <button
                type="button"
                className="hover:underline"
                onClick={() => {
                  setRequiresTwoFactor(false);
                  setTwoFactorCode("");
                  setError(null);
                }}
              >
                Back
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="border-b border-[var(--q-border-subtle)] pb-4">
        <CardTitle className="text-xl">Sign in to QuadOS</CardTitle>
        <CardDescription>Access your organization&apos;s ERP workspace.</CardDescription>
      </CardHeader>
      <CardContent className="pt-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          {resetSuccess ? (
            <Alert variant="success">
              Your password has been reset. Please sign in with your new password.
            </Alert>
          ) : null}
          {error ? <Alert variant="destructive">{error}</Alert> : null}
          <div className="space-y-1.5">
            <Label htmlFor="sign-in-email">Email</Label>
            <Input
              id="sign-in-email"
              type="email"
              autoComplete="email"
              required
              placeholder="name@company.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="sign-in-password">Password</Label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-[var(--q-accent)] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="sign-in-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? "Signing in..." : "Sign In"}
          </Button>
          <p className="text-center text-sm text-[var(--q-ink-muted)]">
            New to QuadOS?{" "}
            <Link href="/sign-up" className="font-semibold text-[var(--q-accent)] hover:underline">
              Create an account
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <Card>
          <CardContent className="py-8 text-center text-sm text-[var(--q-ink-muted)]">
            Loading...
          </CardContent>
        </Card>
      }
    >
      <SignInForm />
    </Suspense>
  );
}
