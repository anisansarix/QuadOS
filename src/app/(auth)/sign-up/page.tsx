"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/server/auth/client";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [allowPublicSignup, setAllowPublicSignup] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/auth/config")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { data?: { allowPublicSignup?: boolean } } | null) => {
        if (active && payload?.data?.allowPublicSignup === false) {
          setAllowPublicSignup(false);
        }
      })
      .catch(() => {
        // Leave default enabled on transient fetch error; server enforces policy.
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const result = await authClient.signUp.email({ name, email, password });
      if (result.error) {
        setError(result.error.message ?? "Could not create account.");
        return;
      }
      router.push("/onboarding");
      router.refresh();
    } catch {
      setError("Unable to create account right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="border-b border-[var(--q-border-subtle)] pb-4">
        <CardTitle className="text-xl">Create your account</CardTitle>
        <CardDescription>Start setting up your Indian B2B workspace in minutes.</CardDescription>
      </CardHeader>
      <CardContent className="pt-5">
        {!allowPublicSignup ? (
          <div className="space-y-4">
            <Alert variant="warning">
              Public sign-up is disabled on this workspace. Ask an organization administrator for an
              invitation link to join.
            </Alert>
            <p className="text-center text-sm text-[var(--q-ink-muted)]">
              Already have an account?{" "}
              <Link
                href="/sign-in"
                className="font-semibold text-[var(--q-accent)] hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? <Alert variant="destructive">{error}</Alert> : null}
            <div className="space-y-1.5">
              <Label htmlFor="sign-up-name">Full Name</Label>
              <Input
                id="sign-up-name"
                type="text"
                autoComplete="name"
                required
                placeholder="Ananya Deshmukh"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sign-up-email">Email</Label>
              <Input
                id="sign-up-email"
                type="email"
                autoComplete="email"
                required
                placeholder="name@company.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sign-up-password">Password</Label>
              <Input
                id="sign-up-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Creating account..." : "Create Account"}
            </Button>
            <p className="text-center text-sm text-[var(--q-ink-muted)]">
              Already have an account?{" "}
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
