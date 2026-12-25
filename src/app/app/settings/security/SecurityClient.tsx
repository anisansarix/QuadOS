"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractTotpSecret } from "@/lib/auth-helpers";
import { authClient } from "@/server/auth/client";

export function SecurityClient({
  userEmail,
  roleSlug,
  emailVerified,
  twoFactorEnabled: initialTwoFactorEnabled,
}: {
  userEmail: string;
  roleSlug: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [sendingVerification, setSendingVerification] = useState(false);

  const [twoFactorEnabled, setTwoFactorEnabled] = useState(initialTwoFactorEnabled);
  const [password, setPassword] = useState("");
  const [setupData, setSetupData] = useState<{
    totpURI: string;
    secret: string | null;
    backupCodes: string[];
  } | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleResendVerification() {
    setMessage(null);
    setSendingVerification(true);
    try {
      const result = await authClient.sendVerificationEmail({
        email: userEmail,
        callbackURL: "/app/settings/security",
      });
      if (result.error) {
        setMessage({
          type: "destructive",
          text: result.error.message ?? "Could not send verification email.",
        });
        return;
      }
      setMessage({
        type: "success",
        text: "Verification email sent. Check your inbox (or server console in dev mode).",
      });
    } finally {
      setSendingVerification(false);
    }
  }

  async function handleEnable2FA(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const result = await authClient.twoFactor.enable({ password });
      if (result.error || !result.data || !("totpURI" in result.data)) {
        setMessage({
          type: "destructive",
          text: result.error?.message ?? "Could not start two-factor setup.",
        });
        return;
      }
      setSetupData({
        totpURI: result.data.totpURI,
        secret: extractTotpSecret(result.data.totpURI),
        backupCodes: result.data.backupCodes ?? [],
      });
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm2FA(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({ code: verifyCode.trim() });
      if (result.error) {
        setMessage({
          type: "destructive",
          text: result.error.message ?? "Invalid 6-digit code. Please try again.",
        });
        return;
      }
      setTwoFactorEnabled(true);
      setSetupData(null);
      setVerifyCode("");
      setMessage({
        type: "success",
        text: "Two-factor authentication is now enabled on your account.",
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable2FA(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const result = await authClient.twoFactor.disable({ password });
      if (result.error) {
        setMessage({
          type: "destructive",
          text: result.error.message ?? "Could not disable two-factor authentication.",
        });
        return;
      }
      setTwoFactorEnabled(false);
      setPassword("");
      setMessage({
        type: "success",
        text: "Two-factor authentication has been disabled.",
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      {roleSlug === "owner" && !twoFactorEnabled ? (
        <Alert variant="warning">
          Recommended for Organization Owners: enable TOTP two-factor authentication to protect
          financial postings, team roles, and statutory GST data.
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Email Verification</CardTitle>
              <CardDescription>{userEmail}</CardDescription>
            </div>
            <Badge variant={emailVerified ? "default" : "secondary"}>
              {emailVerified ? "Verified" : "Unverified"}
            </Badge>
          </div>
        </CardHeader>
        {!emailVerified ? (
          <CardContent>
            <Button
              type="button"
              variant="outline"
              disabled={sendingVerification}
              onClick={handleResendVerification}
            >
              {sendingVerification ? "Sending..." : "Resend Verification Email"}
            </Button>
          </CardContent>
        ) : null}
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Two-Factor Authentication (TOTP)</CardTitle>
              <CardDescription>
                Use Google Authenticator, 1Password, Authy, or any RFC-6238 TOTP app.
              </CardDescription>
            </div>
            <Badge variant={twoFactorEnabled ? "default" : "outline"}>
              {twoFactorEnabled ? "Enabled" : "Not Enabled"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {setupData ? (
            <div className="space-y-4">
              <Alert variant="warning">
                Save your backup codes in a secure password manager before confirming setup.
              </Alert>
              {setupData.secret ? (
                <div className="space-y-1">
                  <Label>Manual Setup Secret (Base32)</Label>
                  <div className="rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface-muted)] px-3 py-2 font-mono text-sm tracking-wider text-[var(--q-ink)] select-all">
                    {setupData.secret}
                  </div>
                </div>
              ) : null}
              <div className="space-y-1">
                <Label>Authenticator URI (`otpauth://`)</Label>
                <div className="overflow-x-auto rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface-muted)] px-3 py-2 font-mono text-xs text-[var(--q-ink-muted)] select-all">
                  {setupData.totpURI}
                </div>
              </div>
              {setupData.backupCodes.length > 0 ? (
                <div className="space-y-1.5">
                  <Label>One-Time Backup Codes</Label>
                  <div className="grid grid-cols-2 gap-2 rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface-muted)] p-3 font-mono text-xs text-[var(--q-ink)] sm:grid-cols-3">
                    {setupData.backupCodes.map((code) => (
                      <span key={code} className="select-all">
                        {code}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              <form onSubmit={handleConfirm2FA} className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="totp-confirm-code">Enter 6-digit code to confirm</Label>
                  <Input
                    id="totp-confirm-code"
                    type="text"
                    inputMode="numeric"
                    required
                    placeholder="000000"
                    className="w-40 font-mono"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={busy}>
                  {busy ? "Verifying..." : "Confirm & Enable 2FA"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSetupData(null);
                    setVerifyCode("");
                  }}
                >
                  Cancel
                </Button>
              </form>
            </div>
          ) : twoFactorEnabled ? (
            <form onSubmit={handleDisable2FA} className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="disable-2fa-password">Current Password</Label>
                <Input
                  id="disable-2fa-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-64"
                />
              </div>
              <Button type="submit" variant="outline" disabled={busy}>
                {busy ? "Disabling..." : "Disable 2FA"}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleEnable2FA} className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="enable-2fa-password">Confirm Current Password</Label>
                <Input
                  id="enable-2fa-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-64"
                />
              </div>
              <Button type="submit" disabled={busy}>
                {busy ? "Starting setup..." : "Enable 2FA"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
