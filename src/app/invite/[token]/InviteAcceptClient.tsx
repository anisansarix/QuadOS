"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/server/auth/client";

export function InviteAcceptClient({
  token,
  preview,
  currentUser,
}: {
  token: string;
  preview: {
    organizationName: string;
    roleName: string;
    invitedEmail: string;
    status: string;
    expiresAt: string;
    hasExistingAccount: boolean;
  } | null;
  currentUser: { name: string; email: string } | null;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!preview) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Invalid Invitation</CardTitle>
          <CardDescription>
            This invitation link could not be found or has an invalid format.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/sign-in" className="text-sm font-semibold text-[var(--q-accent)] underline">
            Return to Sign In
          </Link>
        </CardContent>
      </Card>
    );
  }

  const emailMatches =
    currentUser !== null &&
    currentUser.email.trim().toLowerCase() === preview.invitedEmail.trim().toLowerCase();

  async function acceptExisting() {
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/platform/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setError(payload.error?.message ?? "Could not accept invitation.");
        return;
      }
      router.push("/app");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function registerAndAccept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/platform/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, password }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setError(payload.error?.message ?? "Could not create account and accept invitation.");
        return;
      }
      router.push("/app");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    await authClient.signOut();
    router.refresh();
  }

  return (
    <Card>
      <CardHeader className="border-b border-[var(--q-border-subtle)] pb-4">
        <div className="mb-1 flex items-center gap-2">
          <Badge variant="outline">{preview.roleName}</Badge>
          <Badge variant={preview.status === "PENDING" ? "secondary" : "outline"}>
            {preview.status}
          </Badge>
        </div>
        <CardTitle className="text-xl">Join {preview.organizationName}</CardTitle>
        <CardDescription>
          Invitation for{" "}
          <span className="font-medium text-[var(--q-ink)]">{preview.invitedEmail}</span>
          {" · "}Expires {preview.expiresAt.slice(0, 10)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-5">
        {error ? <Alert variant="destructive">{error}</Alert> : null}

        {preview.status !== "PENDING" ? (
          <div className="space-y-3">
            <Alert variant="destructive">
              This invitation is {preview.status.toLowerCase()} and can no longer be accepted.
            </Alert>
            <Link
              href="/sign-in"
              className="inline-block text-sm font-semibold text-[var(--q-accent)] hover:underline"
            >
              Go to Sign In
            </Link>
          </div>
        ) : currentUser ? (
          emailMatches ? (
            <div className="space-y-3">
              <p className="text-sm text-[var(--q-ink-muted)]">
                Signed in as <strong className="text-[var(--q-ink)]">{currentUser.email}</strong>.
              </p>
              <Button
                type="button"
                className="w-full"
                disabled={submitting}
                onClick={acceptExisting}
              >
                {submitting ? "Joining..." : "Accept & Join Organization"}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <Alert variant="destructive">
                You are signed in as {currentUser.email}, but this invitation was sent to{" "}
                {preview.invitedEmail}. Please sign out and continue with the invited email.
              </Alert>
              <Button type="button" variant="outline" className="w-full" onClick={handleSignOut}>
                Sign Out &amp; Switch Account
              </Button>
            </div>
          )
        ) : preview.hasExistingAccount ? (
          <div className="space-y-3">
            <p className="text-sm text-[var(--q-ink-muted)]">
              An account already exists for{" "}
              <strong className="text-[var(--q-ink)]">{preview.invitedEmail}</strong>. Sign in to
              accept this invitation.
            </p>
            <Link
              href={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`}
              className="inline-flex h-10 w-full items-center justify-center rounded-[var(--q-radius)] bg-[var(--q-accent)] px-4 text-sm font-semibold text-[var(--q-accent-ink)] hover:bg-[var(--q-accent-hover)]"
            >
              Sign in to accept
            </Link>
          </div>
        ) : (
          <form onSubmit={registerAndAccept} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="invite-name">Full Name</Label>
              <Input
                id="invite-name"
                type="text"
                autoComplete="name"
                required
                placeholder="Your full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-password">Create Password</Label>
              <Input
                id="invite-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Creating account..." : "Create Account & Join"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
