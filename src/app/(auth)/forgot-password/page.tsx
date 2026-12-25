"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/server/auth/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const redirectTo =
        typeof window !== "undefined"
          ? `${window.location.origin}/reset-password`
          : "/reset-password";
      await authClient.requestPasswordReset({ email, redirectTo });
      setSubmitted(true);
    } catch {
      setError("Unable to process your request right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="border-b border-[var(--q-border-subtle)] pb-4">
        <CardTitle className="text-xl">Reset your password</CardTitle>
        <CardDescription>
          Enter your email address and we&apos;ll send a link to choose a new password.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-5">
        {submitted ? (
          <div className="space-y-4">
            <Alert variant="success">
              If an account exists for that email, a reset link has been sent.
            </Alert>
            <p className="text-center text-sm text-[var(--q-ink-muted)]">
              <Link
                href="/sign-in"
                className="font-semibold text-[var(--q-accent)] hover:underline"
              >
                Return to Sign In
              </Link>
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? <Alert variant="destructive">{error}</Alert> : null}
            <div className="space-y-1.5">
              <Label htmlFor="forgot-email">Email</Label>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                required
                placeholder="name@company.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Sending link..." : "Send Reset Link"}
            </Button>
            <p className="text-center text-sm text-[var(--q-ink-muted)]">
              Remembered your password?{" "}
              <Link
                href="/sign-in"
                className="font-semibold text-[var(--q-accent)] hover:underline"
              >
                Sign in
              </Link>
            </p>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
