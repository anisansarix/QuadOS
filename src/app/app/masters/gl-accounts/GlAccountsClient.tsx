"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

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

export interface GlAccountRow {
  id: string;
  code: string;
  name: string;
  accountType: string;
  systemRole: string | null;
  isPaymentAccount: boolean;
  isSystem: boolean;
  isActive: boolean;
}

export function GlAccountsClient({
  companyId,
  initialAccounts,
  canWrite,
}: {
  companyId: string;
  initialAccounts: GlAccountRow[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [editing, setEditing] = useState<GlAccountRow | null>(null);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<
    "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE"
  >("EXPENSE");
  const [isPaymentAccount, setIsPaymentAccount] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    if (typeFilter === "ALL") return initialAccounts;
    return initialAccounts.filter((acct) => acct.accountType === typeFilter);
  }, [initialAccounts, typeFilter]);

  function resetForm() {
    setEditing(null);
    setCode("");
    setName("");
    setAccountType("EXPENSE");
    setIsPaymentAccount(false);
    setIsActive(true);
  }

  function startEdit(acct: GlAccountRow) {
    setEditing(acct);
    setCode(acct.code);
    setName(acct.name);
    setAccountType(acct.accountType as "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE");
    setIsPaymentAccount(acct.isPaymentAccount);
    setIsActive(acct.isActive);
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSubmitting(true);
    try {
      const url = editing
        ? `/api/v1/masters/gl-accounts/${editing.id}`
        : "/api/v1/masters/gl-accounts";
      const method = editing ? "PATCH" : "POST";
      const bodyPayload = editing
        ? {
            name,
            ...(editing.isSystem
              ? {}
              : {
                  accountType,
                  isPaymentAccount: accountType === "ASSET" ? isPaymentAccount : false,
                  isActive,
                }),
          }
        : {
            companyId,
            code,
            name,
            accountType,
            isPaymentAccount: accountType === "ASSET" ? isPaymentAccount : false,
            isActive,
          };

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: body.error?.message ?? "Could not save GL account.",
        });
        return;
      }

      setMessage({
        type: "success",
        text: editing ? "GL account updated." : "GL account created.",
      });
      resetForm();
      router.refresh();
    } catch {
      setMessage({ type: "destructive", text: "Network error while saving GL account." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Chart of Accounts</CardTitle>
            <CardDescription>
              System accounts are protected against deactivation and account-type changes.
            </CardDescription>
          </div>
          <Select
            aria-label="Filter by account type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-44"
          >
            <option value="ALL">All Account Types</option>
            <option value="ASSET">Asset</option>
            <option value="LIABILITY">Liability</option>
            <option value="EQUITY">Equity</option>
            <option value="INCOME">Income</option>
            <option value="EXPENSE">Expense</option>
          </Select>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Account Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                {canWrite ? <TableHead className="text-right">Action</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((acct) => (
                <TableRow key={acct.id}>
                  <TableCell className="font-mono text-xs font-medium">{acct.code}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{acct.name}</span>
                      {acct.isSystem ? <Badge variant="secondary">System</Badge> : null}
                      {acct.isPaymentAccount ? <Badge variant="outline">Payment</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{acct.accountType}</Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--q-ink-subtle)]">
                    {acct.systemRole ?? "Custom"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={acct.isActive ? "success" : "secondary"}>
                      {acct.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </TableCell>
                  {canWrite ? (
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => startEdit(acct)}>
                        Edit
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>{editing ? "Edit GL Account" : "Add Custom GL Account"}</CardTitle>
            {editing?.isSystem ? (
              <CardDescription>
                This is a protected system account. Only the display name can be updated.
              </CardDescription>
            ) : (
              <CardDescription>Add a custom ledger account for your business.</CardDescription>
            )}
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="gl-code">Account Code</Label>
                <Input
                  id="gl-code"
                  required
                  disabled={Boolean(editing)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="5300"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gl-name">Account Name</Label>
                <Input
                  id="gl-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Office Rent"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gl-type">Account Type</Label>
                <Select
                  id="gl-type"
                  disabled={Boolean(editing?.isSystem)}
                  value={accountType}
                  onChange={(e) => {
                    const nextType = e.target.value as
                      "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
                    setAccountType(nextType);
                    if (nextType !== "ASSET") setIsPaymentAccount(false);
                  }}
                >
                  <option value="ASSET">Asset</option>
                  <option value="LIABILITY">Liability</option>
                  <option value="EQUITY">Equity</option>
                  <option value="INCOME">Income</option>
                  <option value="EXPENSE">Expense</option>
                </Select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 sm:col-span-3">
                <div className="flex flex-wrap items-center gap-5">
                  <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
                    <input
                      type="checkbox"
                      checked={editing?.isSystem ? true : isActive}
                      disabled={Boolean(editing?.isSystem)}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--q-border)]"
                    />
                    Active
                  </label>
                  {accountType === "ASSET" ? (
                    <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
                      <input
                        type="checkbox"
                        checked={isPaymentAccount}
                        disabled={Boolean(
                          editing?.isSystem &&
                          (editing.systemRole === "CASH" || editing.systemRole === "BANK"),
                        )}
                        onChange={(e) => setIsPaymentAccount(e.target.checked)}
                        className="h-4 w-4 rounded border-[var(--q-border)]"
                      />
                      Payment Account (Cash/Bank)
                    </label>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  {editing ? (
                    <Button type="button" variant="outline" onClick={resetForm}>
                      Cancel
                    </Button>
                  ) : null}
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Saving..." : editing ? "Update Account" : "Add Account"}
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
