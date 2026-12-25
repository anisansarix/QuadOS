"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatInrNumber } from "@/lib/money";
import type { TrialBalanceReport } from "@/modules/reports";

interface GlLedgerResult {
  account: { id: string; code: string; name: string; accountType: string };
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
    partyName: string | null;
    description: string;
    debit: string;
    credit: string;
    runningBalance: string;
    balanceType: "Dr" | "Cr";
  }>;
}

export function TrialBalanceClient({
  companyId,
  initialReport,
}: {
  companyId: string;
  initialReport: TrialBalanceReport;
}) {
  const [fromDate, setFromDate] = useState(initialReport.fromDate);
  const [toDate, setToDate] = useState(initialReport.toDate);
  const [report, setReport] = useState<TrialBalanceReport>(initialReport);
  const [ledger, setLedger] = useState<GlLedgerResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRefresh(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setLedger(null);
    try {
      const res = await fetch(
        `/api/v1/reports/trial-balance?companyId=${encodeURIComponent(companyId)}&fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}`,
      );
      const json = (await res.json()) as {
        data?: TrialBalanceReport;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load trial balance.");
        return;
      }
      setReport(json.data);
    } catch {
      setError("Network error while loading trial balance.");
    } finally {
      setLoading(false);
    }
  }

  async function handleViewLedger(glAccountId: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/reports/gl-ledger?companyId=${encodeURIComponent(companyId)}&glAccountId=${encodeURIComponent(glAccountId)}&fromDate=${encodeURIComponent(report.fromDate)}&toDate=${encodeURIComponent(report.toDate)}`,
      );
      const json = (await res.json()) as {
        data?: GlLedgerResult;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load GL account ledger.");
        return;
      }
      setLedger(json.data);
    } catch {
      setError("Network error while loading GL account ledger.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleRefresh} className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="tb-from">From Date</Label>
              <Input
                id="tb-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tb-to">To Date</Label>
              <Input
                id="tb-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? "Loading…" : "Run Report"}
            </Button>
            <div className="ml-auto">
              <Badge variant={report.isBalanced ? "success" : "destructive"}>
                {report.isBalanced ? "Balanced" : "Out of Balance"}
              </Badge>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>
            Trial Balance ({report.fromDate} to {report.toDate})
          </CardTitle>
          <CardDescription>
            Closing Debit: ₹{formatInrNumber(report.totalClosingDebit)} • Closing Credit: ₹
            {formatInrNumber(report.totalClosingCredit)}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {report.rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No posted journal entries found for this period.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Account Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Opening Dr</TableHead>
                    <TableHead className="text-right">Opening Cr</TableHead>
                    <TableHead className="text-right">Period Dr</TableHead>
                    <TableHead className="text-right">Period Cr</TableHead>
                    <TableHead className="text-right">Closing Dr</TableHead>
                    <TableHead className="text-right">Closing Cr</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.rows.map((row) => (
                    <TableRow key={row.glAccountId}>
                      <TableCell className="font-mono text-xs">{row.code}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-xs text-[var(--q-ink-subtle)]">
                        {row.accountType}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatInrNumber(row.openingDebit)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatInrNumber(row.openingCredit)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatInrNumber(row.periodDebit)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatInrNumber(row.periodCredit)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium">
                        {formatInrNumber(row.closingDebit)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium">
                        {formatInrNumber(row.closingCredit)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleViewLedger(row.glAccountId)}
                        >
                          View Ledger
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-[var(--q-canvas)] font-semibold">
                    <TableCell colSpan={3}>Grand Totals</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalOpeningDebit)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalOpeningCredit)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalPeriodDebit)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalPeriodCredit)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalClosingDebit)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalClosingCredit)}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {ledger ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>
                  GL Ledger: {ledger.account.code} — {ledger.account.name}
                </CardTitle>
                <CardDescription>
                  Opening: ₹{formatInrNumber(ledger.openingBalance)} {ledger.openingBalanceType} •
                  Closing: ₹{formatInrNumber(ledger.closingBalance)} {ledger.closingBalanceType}
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => setLedger(null)}>
                Close Ledger
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Entry #</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Party</TableHead>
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
                      <TableCell>{entry.partyName ?? "—"}</TableCell>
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
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
