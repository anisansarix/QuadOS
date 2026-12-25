"use client";

import { Download } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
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
import type { ProfitAndLossReport, StatementAccountRow } from "@/modules/reports";

function SectionTable({
  title,
  rows,
  totalLabel,
  totalValue,
}: {
  title: string;
  rows: StatementAccountRow[];
  totalLabel: string;
  totalValue: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">Code</TableHead>
              <TableHead>Account Name</TableHead>
              <TableHead className="text-right">Amount (INR)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-center text-sm text-[var(--q-ink-subtle)]">
                  No postings in this section.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.glAccountId}>
                  <TableCell className="font-mono text-xs">{r.code}</TableCell>
                  <TableCell>{r.name}</TableCell>
                  <TableCell className="text-right font-mono">
                    ₹{formatInrNumber(r.amount)}
                  </TableCell>
                </TableRow>
              ))
            )}
            <TableRow className="bg-[var(--q-canvas)] font-semibold">
              <TableCell colSpan={2}>{totalLabel}</TableCell>
              <TableCell className="text-right font-mono">₹{formatInrNumber(totalValue)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function ProfitAndLossClient({
  companyId,
  initialReport,
}: {
  companyId: string;
  initialReport: ProfitAndLossReport;
}) {
  const [fromDate, setFromDate] = useState(initialReport.fromDate);
  const [toDate, setToDate] = useState(initialReport.toDate);
  const [report, setReport] = useState<ProfitAndLossReport>(initialReport);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/reports/profit-and-loss?companyId=${encodeURIComponent(companyId)}&fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}`,
      );
      const json = (await res.json()) as {
        data?: ProfitAndLossReport;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load Profit & Loss statement.");
        return;
      }
      setReport(json.data);
    } catch {
      setError("Network error while loading Profit & Loss statement.");
    } finally {
      setLoading(false);
    }
  }

  const csvUrl = `/api/v1/reports/profit-and-loss?companyId=${encodeURIComponent(companyId)}&fromDate=${encodeURIComponent(report.fromDate)}&toDate=${encodeURIComponent(report.toDate)}&format=csv`;

  return (
    <div className="space-y-6">
      <Alert variant="default">{report.disclaimer}</Alert>

      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleRun} className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="pnl-from">From Date</Label>
              <Input
                id="pnl-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pnl-to">To Date</Label>
              <Input
                id="pnl-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? "Loading…" : "Run Statement"}
            </Button>
            <div className="ml-auto">
              <Button asChild variant="outline" size="sm">
                <a href={csvUrl}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download P&amp;L CSV
                </a>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Income</CardDescription>
            <CardTitle className="font-mono text-xl">
              ₹{formatInrNumber(report.totalIncome)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Gross Profit</CardDescription>
            <CardTitle className="font-mono text-xl">
              ₹{formatInrNumber(report.grossProfit)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Expenses</CardDescription>
            <CardTitle className="font-mono text-xl">
              ₹{formatInrNumber(report.totalExpenses)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Net Profit / Loss</CardDescription>
            <CardTitle className="font-mono text-xl">
              ₹{formatInrNumber(report.netProfit)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <SectionTable
            title="Operating Revenue"
            rows={report.operatingRevenue}
            totalLabel="Total Operating Revenue"
            totalValue={report.totalOperatingRevenue}
          />
          <SectionTable
            title="Other Income"
            rows={report.otherIncome}
            totalLabel="Total Other Income"
            totalValue={report.totalOtherIncome}
          />
        </div>

        <div className="space-y-6">
          <SectionTable
            title="Direct Expenses (COGS / Purchases)"
            rows={report.directExpenses}
            totalLabel="Total Direct Expenses"
            totalValue={report.totalDirectExpenses}
          />
          <SectionTable
            title="Operating Expenses"
            rows={report.operatingExpenses}
            totalLabel="Total Operating Expenses"
            totalValue={report.totalOperatingExpenses}
          />
        </div>
      </div>
    </div>
  );
}
