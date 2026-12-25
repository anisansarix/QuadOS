"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function MembersClient({
  members,
  roles,
  invitations,
  currentUserRoleSlug,
  canManage,
}: {
  members: Array<{
    membershipId: string;
    userName: string;
    userEmail: string;
    status: string;
    roleId: string;
    roleName: string;
  }>;
  roles: Array<{ id: string; slug: string; name: string }>;
  invitations: Array<{
    id: string;
    email: string;
    roleName: string;
    roleSlug: string;
    status: string;
    expiresAt: string;
    createdAt: string;
  }>;
  currentUserRoleSlug: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const invitableRoles = roles.filter((r) => currentUserRoleSlug === "owner" || r.slug !== "owner");
  const defaultRoleId =
    invitableRoles.find((r) => r.slug === "accountant")?.id ?? invitableRoles[0]?.id ?? "";

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleId, setInviteRoleId] = useState(defaultRoleId);
  const [inviting, setInviting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  async function updateMember(membershipId: string, body: { roleId?: string; status?: string }) {
    setMessage(null);
    const response = await fetch(`/api/v1/platform/members/${membershipId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as { error?: { message?: string } };
    if (!response.ok) {
      setMessage({
        type: "destructive",
        text: payload.error?.message ?? "Failed to update member.",
      });
      return;
    }
    setMessage({ type: "success", text: "Member updated." });
    router.refresh();
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setInviting(true);
    try {
      const response = await fetch("/api/v1/platform/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail,
          roleId: inviteRoleId,
        }),
      });
      const payload = (await response.json()) as {
        data?: { emailSent: boolean };
        error?: { message?: string };
      };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to send invitation.",
        });
        return;
      }
      setInviteEmail("");
      setMessage({
        type: "success",
        text: payload.data?.emailSent
          ? "Invitation created and sent via email."
          : "Invitation created, but email delivery failed. Check SMTP/Resend settings.",
      });
      router.refresh();
    } finally {
      setInviting(false);
    }
  }

  async function handleRevoke(invitationId: string) {
    setMessage(null);
    setRevokingId(invitationId);
    try {
      const response = await fetch(`/api/v1/platform/invitations/${invitationId}/revoke`, {
        method: "POST",
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to revoke invitation.",
        });
        return;
      }
      setMessage({ type: "success", text: "Invitation revoked." });
      router.refresh();
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Invite Team Member</CardTitle>
            <CardDescription>
              Send a time-limited single-use invitation link that expires in 7 days.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleInvite} className="grid gap-4 sm:grid-cols-[1fr_220px_auto]">
              <div className="space-y-1.5">
                <Label htmlFor="invite-email">Email Address</Label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  placeholder="colleague@company.in"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-role">Role</Label>
                <Select
                  id="invite-role"
                  value={inviteRoleId}
                  onChange={(e) => setInviteRoleId(e.target.value)}
                >
                  {invitableRoles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={inviting || !inviteRoleId}>
                  {inviting ? "Sending..." : "Send Invite"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Organization Members</CardTitle>
          <CardDescription>
            Last-owner protection prevents removing or suspending the sole active owner.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => (
                <TableRow key={member.membershipId}>
                  <TableCell>
                    <p className="font-medium text-[var(--q-ink)]">{member.userName}</p>
                    <p className="text-xs text-[var(--q-ink-subtle)]">{member.userEmail}</p>
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Select
                        aria-label={`Role for ${member.userEmail}`}
                        value={member.roleId}
                        onChange={(e) =>
                          updateMember(member.membershipId, { roleId: e.target.value })
                        }
                        className="max-w-44"
                      >
                        {roles.map((role) => (
                          <option key={role.id} value={role.id}>
                            {role.name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Badge variant="outline">{member.roleName}</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Select
                        aria-label={`Status for ${member.userEmail}`}
                        value={member.status}
                        onChange={(e) =>
                          updateMember(member.membershipId, { status: e.target.value })
                        }
                        className="max-w-36"
                      >
                        <option value="active">Active</option>
                        <option value="invited">Invited</option>
                        <option value="suspended">Suspended</option>
                      </Select>
                    ) : (
                      <Badge variant="secondary">{member.status}</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending &amp; Recent Invitations</CardTitle>
          <CardDescription>
            Track issued invitation links, acceptance status, and expiry dates.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {invitations.length === 0 ? (
            <p className="text-sm text-[var(--q-ink-muted)]">No invitations have been sent yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Expires</TableHead>
                  {canManage ? <TableHead className="text-right">Action</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-medium text-[var(--q-ink)]">{inv.email}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{inv.roleName}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          inv.status === "ACCEPTED"
                            ? "default"
                            : inv.status === "PENDING"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {inv.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-[var(--q-ink-muted)]">
                      {inv.expiresAt.slice(0, 10)}
                    </TableCell>
                    {canManage ? (
                      <TableCell className="text-right">
                        {inv.status === "PENDING" &&
                        (currentUserRoleSlug === "owner" || inv.roleSlug !== "owner") ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={revokingId === inv.id}
                            onClick={() => handleRevoke(inv.id)}
                          >
                            {revokingId === inv.id ? "Revoking..." : "Revoke"}
                          </Button>
                        ) : (
                          <span className="text-xs text-[var(--q-ink-subtle)]">—</span>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
