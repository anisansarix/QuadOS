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
import { useIdempotencyKey } from "@/lib/idempotency-client";

interface LineDraft {
  glAccountId: string;
  partyId: string;
  debit: string;
  credit: string;
  description: string;
}

const REVERSIBLE_TYPES = new Set(["MANUAL", "CONTRA", "OPENING_BALANCE"]);

export function JournalsClient({
  companyId,
  branches,
  glAccounts,
  parties,
  journals,
  todayIst,
  canPost,
}: {
  companyId: string;
  branches: Array<{ id: string; name: string; code: string }>;
  glAccounts: Array<{
    id: string;
    code: string;
    name: string;
    systemRole: string | null;
    isPaymentAccount: boolean;
  }>;
  parties: Array<{ id: string; name: string; partyType: string }>;
  journals: Array<{
    id: string;
    entryNumber: string;
    entryDate: string;
    sourceDocType: string;
    narration: string | null;
    totalDebit: string;
    isReversed: boolean;
    reversalReason: string | null;
  }>;
  todayIst: string;
  canPost: boolean;
}) {
  const router = useRouter();
  const manualKey = useIdempotencyKey();
  const contraKey = useIdempotencyKey();
  const reverseKey = useIdempotencyKey();

  const paymentAccounts = glAccounts.filter((a) => a.isPaymentAccount);
  const [tab, setTab] = useState<"ledger" | "manual" | "contra">("ledger");
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  // Manual Journal form
  const [entryDate, setEntryDate] = useState(todayIst);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [narration, setNarration] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([
    { glAccountId: glAccounts[0]?.id ?? "", partyId: "", debit: "", credit: "", description: "" },
    { glAccountId: glAccounts[1]?.id ?? "", partyId: "", debit: "", credit: "", description: "" },
  ]);

  // Contra form
  const [contraDate, setContraDate] = useState(todayIst);
  const [fromAcctId, setFromAcctId] = useState(paymentAccounts[0]?.id ?? "");
  const [toAcctId, setToAcctId] = useState(paymentAccounts[1]?.id ?? paymentAccounts[0]?.id ?? "");
  const [contraAmount, setContraAmount] = useState("");
  const [contraNarration, setContraNarration] = useState("");

  // Reverse modal-less inline state
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reversalDate, setReversalDate] = useState(todayIst);
  const [reversalReason, setReversalReason] = useState("");

  const totalDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);

  async function handlePostManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const payloadBody = {
        companyId,
        branchId: branchId || null,
        voucherType: "MANUAL" as const,
        entryDate,
        narration,
        lines: lines.map((l) => ({
          glAccountId: l.glAccountId,
          partyId: l.partyId || null,
          debit: l.debit.trim() || "0.0000",
          credit: l.credit.trim() || "0.0000",
          description: l.description.trim() || null,
        })),
      };
      const bodyJson = JSON.stringify(payloadBody);
      const response = await fetch("/api/v1/accounting/journals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": manualKey.getKey(bodyJson),
        },
        body: bodyJson,
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to post manual journal.",
        });
        return;
      }
      manualKey.reset();
      setNarration("");
      setMessage({ type: "success", text: "Manual journal posted." });
      setTab("ledger");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handlePostContra(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const amt = contraAmount.trim();
      const bodyJson = JSON.stringify({
        companyId,
        branchId: branchId || null,
        voucherType: "CONTRA",
        entryDate: contraDate,
        narration: contraNarration.trim() || "Cash/Bank contra transfer",
        lines: [
          { glAccountId: toAcctId, debit: amt, credit: "0.0000", description: "Transfer in" },
          { glAccountId: fromAcctId, debit: "0.0000", credit: amt, description: "Transfer out" },
        ],
      });
      const response = await fetch("/api/v1/accounting/journals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": contraKey.getKey(bodyJson),
        },
        body: bodyJson,
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to post contra transfer.",
        });
        return;
      }
      contraKey.reset();
      setContraAmount("");
      setContraNarration("");
      setMessage({ type: "success", text: "Contra transfer posted." });
      setTab("ledger");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleReverse(journalId: string) {
    setMessage(null);
    setBusy(true);
    try {
      const bodyJson = JSON.stringify({ reversalDate, reason: reversalReason });
      const response = await fetch(`/api/v1/accounting/journals/${journalId}/reverse`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": reverseKey.getKey(`${journalId}:${bodyJson}`),
        },
        body: bodyJson,
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to reverse journal entry.",
        });
        return;
      }
      reverseKey.reset();
      setReversingId(null);
      setReversalReason("");
      setMessage({ type: "success", text: "Journal reversed via append-only REVERSAL entry." });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={tab === "ledger" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("ledger")}
        >
          Journal Ledger
        </Button>
        {canPost ? (
          <>
            <Button
              type="button"
              variant={tab === "manual" ? "default" : "outline"}
              size="sm"
              onClick={() => setTab("manual")}
            >
              New Manual Journal
            </Button>
            <Button
              type="button"
              variant={tab === "contra" ? "default" : "outline"}
              size="sm"
              onClick={() => setTab("contra")}
            >
              New Contra Transfer
            </Button>
          </>
        ) : null}
      </div>

      {tab === "manual" && canPost ? (
        <Card>
          <CardHeader>
            <CardTitle>Post Manual Journal</CardTitle>
            <CardDescription>
              AR/AP lines require a party so Party Ledger remains reconciled with Trial Balance.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePostManual} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="mj-date">Entry Date</Label>
                  <Input
                    id="mj-date"
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mj-branch">Branch</Label>
                  <Select
                    id="mj-branch"
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mj-narration">Narration</Label>
                  <Input
                    id="mj-narration"
                    required
                    placeholder="e.g., Capital infusion / Bank charges"
                    value={narration}
                    onChange={(e) => setNarration(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                {lines.map((line, idx) => {
                  const acct = glAccounts.find((a) => a.id === line.glAccountId);
                  const needsParty = acct?.systemRole === "AR" || acct?.systemRole === "AP";
                  return (
                    <div key={idx} className="grid gap-2 sm:grid-cols-[2fr_1.5fr_1fr_1fr_auto]">
                      <Select
                        aria-label={`Line ${idx + 1} account`}
                        value={line.glAccountId}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, glAccountId: e.target.value } : p,
                            ),
                          )
                        }
                      >
                        {glAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label={`Line ${idx + 1} party`}
                        value={line.partyId}
                        required={needsParty}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, partyId: e.target.value } : p)),
                          )
                        }
                      >
                        <option value="">{needsParty ? "Party required *" : "No party"}</option>
                        {parties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                      <Input
                        type="text"
                        placeholder="Debit"
                        value={line.debit}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, debit: e.target.value } : p)),
                          )
                        }
                      />
                      <Input
                        type="text"
                        placeholder="Credit"
                        value={line.credit}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, credit: e.target.value } : p)),
                          )
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={lines.length <= 2}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </Button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      {
                        glAccountId: glAccounts[0]?.id ?? "",
                        partyId: "",
                        debit: "",
                        credit: "",
                        description: "",
                      },
                    ])
                  }
                >
                  + Add Line
                </Button>
                <div className="font-mono text-xs text-[var(--q-ink-muted)]">
                  Dr {totalDebit.toFixed(2)} · Cr {totalCredit.toFixed(2)}
                </div>
                <Button type="submit" disabled={busy}>
                  {busy ? "Posting..." : "Post Manual Journal"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {tab === "contra" && canPost ? (
        <Card>
          <CardHeader>
            <CardTitle>New Contra Transfer</CardTitle>
            <CardDescription>
              Move funds strictly between active Cash and Bank payment accounts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePostContra} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="contra-date">Date</Label>
                <Input
                  id="contra-date"
                  type="date"
                  required
                  value={contraDate}
                  onChange={(e) => setContraDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contra-amount">Amount</Label>
                <Input
                  id="contra-amount"
                  type="text"
                  required
                  placeholder="5000.00"
                  value={contraAmount}
                  onChange={(e) => setContraAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contra-from">From Account (Credit)</Label>
                <Select
                  id="contra-from"
                  value={fromAcctId}
                  onChange={(e) => setFromAcctId(e.target.value)}
                >
                  {paymentAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contra-to">To Account (Debit)</Label>
                <Select
                  id="contra-to"
                  value={toAcctId}
                  onChange={(e) => setToAcctId(e.target.value)}
                >
                  {paymentAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="contra-narration">Narration</Label>
                <Input
                  id="contra-narration"
                  required
                  placeholder="e.g., Cash withdrawal for petty cash"
                  value={contraNarration}
                  onChange={(e) => setContraNarration(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={busy}>
                  {busy ? "Posting..." : "Post Contra Transfer"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {tab === "ledger" ? (
        <Card>
          <CardHeader>
            <CardTitle>Journal Ledger</CardTitle>
            <CardDescription>
              Posted entries are immutable. Direct reversals apply to MANUAL, CONTRA, and
              OPENING_BALANCE entries.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {reversingId ? (
              <div className="space-y-3 rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface-muted)] p-4">
                <p className="text-sm font-semibold text-[var(--q-ink)]">Reverse Journal Entry</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    type="date"
                    value={reversalDate}
                    onChange={(e) => setReversalDate(e.target.value)}
                  />
                  <Input
                    type="text"
                    placeholder="Reason for reversal"
                    value={reversalReason}
                    onChange={(e) => setReversalReason(e.target.value)}
                    className="sm:col-span-2"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || reversalReason.trim().length < 3}
                    onClick={() => handleReverse(reversingId)}
                  >
                    Confirm Reversal
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setReversingId(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Entry #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Narration</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {journals.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell className="font-mono text-xs font-medium">{j.entryNumber}</TableCell>
                    <TableCell className="font-mono text-xs">{j.entryDate}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{j.sourceDocType}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-[var(--q-ink-muted)]">
                      {j.narration ?? "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">{j.totalDebit}</TableCell>
                    <TableCell className="text-right">
                      {j.isReversed ? (
                        <Badge variant="destructive">REVERSED</Badge>
                      ) : canPost && REVERSIBLE_TYPES.has(j.sourceDocType) ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setReversingId(j.id);
                            setReversalDate(todayIst);
                            setReversalReason("");
                          }}
                        >
                          Reverse
                        </Button>
                      ) : (
                        <span className="text-xs text-[var(--q-ink-subtle)]">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
