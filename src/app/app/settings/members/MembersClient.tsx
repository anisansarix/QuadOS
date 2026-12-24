"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  canManage: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );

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

  return (
    <div className="space-y-4">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}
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
    </div>
  );
}
