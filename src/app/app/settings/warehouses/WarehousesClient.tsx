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

export function WarehousesClient({
  companies,
  branches,
  warehouses,
  canCreate,
}: {
  companies: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; companyId: string; name: string; code: string }>;
  warehouses: Array<{
    id: string;
    companyId: string;
    branchId: string | null;
    name: string;
    code: string;
    isDefault: boolean;
    isActive: boolean;
  }>;
  canCreate: boolean;
}) {
  const router = useRouter();
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const [branchId, setBranchId] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  const companyMap = new Map(companies.map((c) => [c.id, c.name]));
  const branchMap = new Map(branches.map((b) => [b.id, `${b.name} (${b.code})`]));
  const companyBranches = branches.filter((b) => b.companyId === companyId);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/platform/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          branchId: branchId || null,
          name,
          code,
          isDefault: false,
          isActive: true,
        }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Could not create warehouse.",
        });
        return;
      }
      setName("");
      setCode("");
      setBranchId("");
      setMessage({ type: "success", text: "Warehouse created." });
      router.refresh();
    } catch {
      setMessage({ type: "destructive", text: "Network error while creating warehouse." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Warehouses</CardTitle>
          <CardDescription>
            Stock locations used when Inventory tracking is enabled.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {warehouses.length === 0 ? (
            <p className="text-sm text-[var(--q-ink-muted)]">No warehouses configured yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Warehouse</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {warehouses.map((wh) => (
                  <TableRow key={wh.id}>
                    <TableCell>
                      <div className="flex items-center gap-2 font-medium">
                        <span>{wh.name}</span>
                        <span className="text-xs text-[var(--q-ink-subtle)]">({wh.code})</span>
                        {wh.isDefault ? <Badge variant="success">Default</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell>{companyMap.get(wh.companyId) ?? "—"}</TableCell>
                    <TableCell>{wh.branchId ? (branchMap.get(wh.branchId) ?? "—") : "—"}</TableCell>
                    <TableCell>
                      <Badge variant={wh.isActive ? "secondary" : "outline"}>
                        {wh.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle>Add Warehouse</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wh-company">Company</Label>
                <Select
                  id="wh-company"
                  value={companyId}
                  onChange={(e) => {
                    setCompanyId(e.target.value);
                    setBranchId("");
                  }}
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-branch">Linked Branch (Optional)</Label>
                <Select
                  id="wh-branch"
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                >
                  <option value="">None</option>
                  {companyBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-name">Warehouse Name</Label>
                <Input
                  id="wh-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-code">Warehouse Code</Label>
                <Input
                  id="wh-code"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="flex justify-end sm:col-span-2">
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Adding..." : "Add Warehouse"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
