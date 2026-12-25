"use client";

import { Download } from "lucide-react";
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
import type { BalanceSheetReport } from "@/modules/reports";

export function BalanceSheetClient({
  companyId,
  initialReport,
}: {
  companyId: string;
  initialReport: BalanceSheetReport;
}) {
  const [asOfDate, setAsOfDate] = useState(initialReport.asOfDate);
  const [report, setReport] = useState<BalanceSheetReport>(initialReport);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/reports/balance-sheet?companyId=${encodeURIComponent(companyId)}&asOfDate=${encodeURIComponent(asOfDate)}`,
      );
      const json = (await res.json()) as {
        data?: BalanceSheetReport;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load Balance Sheet.");
        return;
      }
      setReport(json.data);
    } catch {
      setError("Network error while loading Balance Sheet.");
    } finally {
      setLoading(false);
    }
  }

  const csvUrl = `/api/v1/reports/balance-sheet?companyId=${encodeURIComponent(companyId)}&asOfDate=${encodeURIComponent(report.asOfDate)}&format=csv`;

  return (
    <div className="space-y-6">
      <Alert variant="default">{report.disclaimer}</Alert>

      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleRun} className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="bs-asof">As Of Date</Label>
              <Input
                id="bs-asof"
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? "Loading…" : "Run Balance Sheet"}
            </Button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Badge variant={report.isBalanced ? "success" : "destructive"}>
                {report.isBalanced ? "Balanced" : "Out of Balance"}
              </Badge>
              <Button asChild variant="outline" size="sm">
                <a href={csvUrl}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download Balance Sheet CSV
                </a>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Assets</CardDescription>
            <CardTitle className="font-mono text-xl">
              ₹{formatInrNumber(report.totalAssets)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Liabilities</CardDescription>
            <CardTitle className="font-mono text-xl">
              ₹{formatInrNumber(report.totalLiabilities)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Equity (incl. {report.financialYear} Profit)</CardDescription>
            <CardTitle className="font-mono text-xl">
              ₹{formatInrNumber(report.totalEquity)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Assets</CardTitle>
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
                {report.assets.map((r) => (
                  <TableRow key={r.glAccountId}>
                    <TableCell className="font-mono text-xs">{r.code}</TableCell>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(r.amount)}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-[var(--q-canvas)] font-semibold">
                  <TableCell colSpan={2}>Total Assets</TableCell>
                  <TableCell className="text-right font-mono">
                    ₹{formatInrNumber(report.totalAssets)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Liabilities</CardTitle>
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
                  {report.liabilities.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="text-center text-sm text-[var(--q-ink-subtle)]"
                      >
                        No liabilities.
                      </TableCell>
                    </TableRow>
                  ) : (
                    report.liabilities.map((r) => (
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
                    <TableCell colSpan={2}>Total Liabilities</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalLiabilities)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Equity &amp; Retained Earnings</CardTitle>
              <CardDescription>
                Current FY ({report.financialYear}) starts {report.currentFyStartDate}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableBody>
                  {report.equity.map((r) => (
                    <TableRow key={r.glAccountId}>
                      <TableCell className="w-24 font-mono text-xs">{r.code}</TableCell>
                      <TableCell>{r.name}</TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(r.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-mono text-xs">—</TableCell>
                    <TableCell>Prior Periods Retained Earnings</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.priorPeriodsEarnings)}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-mono text-xs">—</TableCell>
                    <TableCell>Current FY Net Profit ({report.financialYear})</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.currentFyNetProfit)}
                    </TableCell>
                  </TableRow>
                  <TableRow className="bg-[var(--q-canvas)] font-semibold">
                    <TableCell colSpan={2}>Total Equity</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalEquity)}
                    </TableCell>
                  </TableRow>
                  <TableRow className="bg-[var(--q-surface-muted)] font-semibold">
                    <TableCell colSpan={2}>Total Liabilities &amp; Equity</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(report.totalLiabilitiesAndEquity)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
