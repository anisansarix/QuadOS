"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface OrgPickerItem {
  organizationId: string;
  name: string;
  slug: string;
  roleSlug: string;
  roleName: string;
}

export function OrgPicker({ organizations }: { organizations: OrgPickerItem[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loadingOrgId, setLoadingOrgId] = useState<string | null>(null);

  async function selectOrg(organizationId: string) {
    setError(null);
    setLoadingOrgId(organizationId);
    try {
      const response = await fetch("/api/v1/platform/organizations/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { error?: { message?: string } };
        setError(body.error?.message ?? "Could not switch organization.");
        return;
      }
      router.push("/app");
      router.refresh();
    } catch {
      setError("Network error while switching organization.");
    } finally {
      setLoadingOrgId(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Select an organization</CardTitle>
        <CardDescription>Choose which workspace you want to open.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        {organizations.map((org) => (
          <div
            key={org.organizationId}
            className="flex items-center justify-between gap-4 rounded-md border border-[var(--q-border)] p-3"
          >
            <div>
              <p className="font-medium text-[var(--q-ink)]">{org.name}</p>
              <p className="text-xs text-[var(--q-ink-subtle)]">{org.slug}</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">{org.roleName}</Badge>
              <Button
                size="sm"
                disabled={loadingOrgId === org.organizationId}
                onClick={() => selectOrg(org.organizationId)}
              >
                {loadingOrgId === org.organizationId ? "Opening..." : "Open"}
              </Button>
            </div>
          </div>
        ))}
        <div className="pt-2">
          <Button asChild variant="outline" className="w-full">
            <Link href="/onboarding">Create another organization</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
