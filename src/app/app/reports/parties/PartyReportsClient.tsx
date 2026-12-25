"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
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
import { formatInrNumber } from "@/lib/money";
import type { PartyAgingRow } from "@/modules/reports";

interface AgingReportState {
  direction: "AR" | "AP";
  asOfDate: string;
  rows: PartyAgingRow[];
  totals: {
    current: string;
    days1To30: string;
    days31To60: string;
    days61To90: string;
    days90Plus: string;
    totalOutstanding: string;
  };
}

interface PartyLedgerState {
  party: { id: string; code: string; name: string; partyType: string; gstin: string | null };
  fromDate: string;
  toDate: string;
  openingBalance: string;
  openingBalanceType: "Dr" | "Cr";
  closingBalance: string;
  closingBalanceType: "Dr" | "Cr";
  entries: Array<{
    id: string;
    entryDate: string;
    entryNumber: string;
    sourceDocType: string;
    description: string;
    debit: string;
    credit: string;
    runningBalance: string;
    balanceType: "Dr" | "Cr";
  }>;
}

export function PartyReportsClient({
  companyId,
  defaultFromDate,
  defaultToDate,
  initialAging,
  parties,
}: {
  companyId: string;
  defaultFromDate: string;
  defaultToDate: string;
  initialAging: AgingReportState;
  parties: Array<{ id: string; code: string; name: string; partyType: string }>;
}) {
  const [tab, setTab] = useState<"aging" | "ledger">("aging");
  const [direction, setDirection] = useState<"AR" | "AP">(initialAging.direction);
  const [asOfDate, setAsOfDate] = useState(initialAging.asOfDate);
  const [aging, setAging] = useState<AgingReportState>(initialAging);

  const [partyId, setPartyId] = useState(parties[0]?.id ?? "");
  const [fromDate, setFromDate] = useState(defaultFromDate);
  const [toDate, setToDate] = useState(defaultToDate);
  const [ledger, setLedger] = useState<PartyLedgerState | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRunAging(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/reports/aging?companyId=${encodeURIComponent(companyId)}&direction=${encodeURIComponent(direction)}&asOfDate=${encodeURIComponent(asOfDate)}`,
      );
      const json = (await res.json()) as {
        data?: AgingReportState;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load aging report.");
        return;
      }
      setAging(json.data);
    } catch {
      setError("Network error while loading aging report.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRunLedger(e?: FormEvent) {
    e?.preventDefault();
    if (!partyId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/reports/party-ledger?companyId=${encodeURIComponent(companyId)}&partyId=${encodeURIComponent(partyId)}&fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}`,
      );
      const json = (await res.json()) as {
        data?: PartyLedgerState;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load party ledger.");
        return;
      }
      setLedger(json.data);
    } catch {
      setError("Network error while loading party ledger.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={tab === "aging" ? "default" : "outline"}
          onClick={() => setTab("aging")}
        >
          AR / AP Aging
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "ledger" ? "default" : "outline"}
          onClick={() => setTab("ledger")}
        >
          Party Ledger Statement
        </Button>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      {tab === "aging" ? (
        <div className="space-y-6">
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={handleRunAging} className="flex flex-wrap items-end gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="aging-dir">Direction</Label>
                  <Select
                    id="aging-dir"
                    value={direction}
                    onChange={(e) => setDirection(e.target.value as "AR" | "AP")}
                  >
                    <option value="AR">Receivables (AR)</option>
                    <option value="AP">Payables (AP)</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="aging-asof">As Of Date</Label>
                  <Input
                    id="aging-asof"
                    type="date"
                    value={asOfDate}
                    onChange={(e) => setAsOfDate(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" disabled={loading}>
                  {loading ? "Loading…" : "Run Aging"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                {aging.direction === "AR" ? "Receivables (AR)" : "Payables (AP)"} Aging as of{" "}
                {aging.asOfDate}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {aging.rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
                  No open balances found as of {aging.asOfDate}.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Party</TableHead>
                        <TableHead className="text-right">Open Docs</TableHead>
                        <TableHead className="text-right">Current</TableHead>
                        <TableHead className="text-right">1–30 Days</TableHead>
                        <TableHead className="text-right">31–60 Days</TableHead>
                        <TableHead className="text-right">61–90 Days</TableHead>
                        <TableHead className="text-right">90+ Days</TableHead>
                        <TableHead className="text-right">Total Outstanding</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {aging.rows.map((r) => (
                        <TableRow key={r.partyId}>
                          <TableCell className="font-medium">
                            {r.partyName}{" "}
                            <span className="text-xs text-[var(--q-ink-subtle)]">
                              ({r.partyCode})
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-mono">{r.openDocCount}</TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.current)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.days1To30)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.days31To60)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.days61To90)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.days90Plus)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            ₹{formatInrNumber(r.totalOutstanding)}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-[var(--q-canvas)] font-semibold">
                        <TableCell colSpan={2}>Grand Totals</TableCell>
                        <TableCell className="text-right font-mono">
                          ₹{formatInrNumber(aging.totals.current)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          ₹{formatInrNumber(aging.totals.days1To30)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          ₹{formatInrNumber(aging.totals.days31To60)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          ₹{formatInrNumber(aging.totals.days61To90)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          ₹{formatInrNumber(aging.totals.days90Plus)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          ₹{formatInrNumber(aging.totals.totalOutstanding)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={handleRunLedger} className="flex flex-wrap items-end gap-4">
                <div className="min-w-[220px] space-y-1.5">
                  <Label htmlFor="pl-party">Party</Label>
                  <Select
                    id="pl-party"
                    value={partyId}
                    onChange={(e) => setPartyId(e.target.value)}
                    required
                  >
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.partyType})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pl-from">From Date</Label>
                  <Input
                    id="pl-from"
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pl-to">To Date</Label>
                  <Input
                    id="pl-to"
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" disabled={loading || !partyId}>
                  {loading ? "Loading…" : "Load Statement"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {ledger ? (
            <Card>
              <CardHeader>
                <CardTitle>Statement: {ledger.party.name}</CardTitle>
                <CardDescription>
                  Opening: ₹{formatInrNumber(ledger.openingBalance)} {ledger.openingBalanceType} •
                  Closing: ₹{formatInrNumber(ledger.closingBalance)} {ledger.closingBalanceType}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {ledger.entries.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
                    No AR/AP entries found for this party in the selected range.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Entry #</TableHead>
                          <TableHead>Source</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead className="text-right">Debit</TableHead>
                          <TableHead className="text-right">Credit</TableHead>
                          <TableHead className="text-right">Running Balance</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {ledger.entries.map((entry) => (
                          <TableRow key={entry.id}>
                            <TableCell>{entry.entryDate}</TableCell>
                            <TableCell className="font-mono text-xs">{entry.entryNumber}</TableCell>
                            <TableCell className="text-xs">{entry.sourceDocType}</TableCell>
                            <TableCell className="text-sm text-[var(--q-ink-muted)]">
                              {entry.description}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatInrNumber(entry.debit)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatInrNumber(entry.credit)}
                            </TableCell>
                            <TableCell className="text-right font-mono font-medium">
                              ₹{formatInrNumber(entry.runningBalance)} {entry.balanceType}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
