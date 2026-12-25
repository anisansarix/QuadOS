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
import type { GstPurchaseRegisterReport, GstSalesRegisterReport } from "@/modules/reports";

export function GstReportsClient({
  companyId,
  initialSales,
  initialPurchases,
}: {
  companyId: string;
  initialSales: GstSalesRegisterReport;
  initialPurchases: GstPurchaseRegisterReport;
}) {
  const [tab, setTab] = useState<"sales" | "purchases">("sales");
  const [fromDate, setFromDate] = useState(initialSales.fromDate);
  const [toDate, setToDate] = useState(initialSales.toDate);
  const [sales, setSales] = useState<GstSalesRegisterReport>(initialSales);
  const [purchases, setPurchases] = useState<GstPurchaseRegisterReport>(initialPurchases);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const qs = `companyId=${encodeURIComponent(companyId)}&fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}`;
      const [salesRes, purchRes] = await Promise.all([
        fetch(`/api/v1/reports/gst-sales?${qs}`),
        fetch(`/api/v1/reports/gst-purchases?${qs}`),
      ]);
      const salesJson = (await salesRes.json()) as {
        data?: GstSalesRegisterReport;
        error?: { message?: string };
      };
      const purchJson = (await purchRes.json()) as {
        data?: GstPurchaseRegisterReport;
        error?: { message?: string };
      };
      if (!salesRes.ok || !salesJson.data || !purchRes.ok || !purchJson.data) {
        setError(
          salesJson.error?.message ?? purchJson.error?.message ?? "Failed to refresh GST reports.",
        );
        return;
      }
      setSales(salesJson.data);
      setPurchases(purchJson.data);
    } catch {
      setError("Network error while loading GST registers.");
    } finally {
      setLoading(false);
    }
  }

  const salesCsvUrl = `/api/v1/reports/gst-sales?companyId=${encodeURIComponent(companyId)}&fromDate=${encodeURIComponent(sales.fromDate)}&toDate=${encodeURIComponent(sales.toDate)}&format=csv`;
  const purchaseCsvUrl = `/api/v1/reports/gst-purchases?companyId=${encodeURIComponent(companyId)}&fromDate=${encodeURIComponent(purchases.fromDate)}&toDate=${encodeURIComponent(purchases.toDate)}&format=csv`;

  return (
    <div className="space-y-6">
      <Alert variant="default">{sales.disclaimer}</Alert>

      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleRun} className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="gst-from">From Date</Label>
              <Input
                id="gst-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gst-to">To Date</Label>
              <Input
                id="gst-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? "Loading…" : "Run Registers"}
            </Button>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <a href={salesCsvUrl}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download Sales CSV
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href={purchaseCsvUrl}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download Purchase CSV
                </a>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={tab === "sales" ? "default" : "outline"}
          onClick={() => setTab("sales")}
        >
          GST Sales Register (GSTR-1)
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "purchases" ? "default" : "outline"}
          onClick={() => setTab("purchases")}
        >
          GST Purchase Register (ITC) &amp; TDS
        </Button>
      </div>

      {tab === "sales" ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Net Taxable", value: sales.totals.taxableAmount },
              { label: "CGST", value: sales.totals.cgstAmount },
              { label: "SGST", value: sales.totals.sgstAmount },
              { label: "IGST", value: sales.totals.igstAmount },
              { label: "Cess", value: sales.totals.cessAmount },
              { label: "Net Total", value: sales.totals.grandTotal },
            ].map((card) => (
              <Card key={card.label}>
                <CardHeader className="pb-2">
                  <CardDescription>{card.label}</CardDescription>
                  <CardTitle className="font-mono text-base">
                    ₹{formatInrNumber(card.value)}
                  </CardTitle>
                </CardHeader>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Sales Invoices &amp; Credit Notes</CardTitle>
            </CardHeader>
            <CardContent>
              {sales.rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
                  No posted sales documents in this period.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Doc #</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>GSTIN</TableHead>
                        <TableHead>POS</TableHead>
                        <TableHead className="text-right">Taxable</TableHead>
                        <TableHead className="text-right">CGST</TableHead>
                        <TableHead className="text-right">SGST</TableHead>
                        <TableHead className="text-right">IGST</TableHead>
                        <TableHead className="text-right">Grand Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sales.rows.map((r) => (
                        <TableRow key={`${r.documentType}-${r.documentNumber}`}>
                          <TableCell className="font-mono text-xs">{r.documentNumber}</TableCell>
                          <TableCell>{r.documentDate}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.category}</Badge>
                          </TableCell>
                          <TableCell>{r.customerName}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {r.customerGstin ?? "—"}
                          </TableCell>
                          <TableCell>{r.placeOfSupplyStateCode}</TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.taxableAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.cgstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.sgstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.igstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-medium">
                            ₹{formatInrNumber(r.grandTotal)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Aggregated HSN/SAC Summary</CardTitle>
            </CardHeader>
            <CardContent>
              {sales.hsnSummary.length === 0 ? (
                <p className="py-4 text-center text-sm text-[var(--q-ink-subtle)]">
                  No HSN/SAC data.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>HSN/SAC</TableHead>
                        <TableHead>Tax Type</TableHead>
                        <TableHead className="text-right">Rate %</TableHead>
                        <TableHead className="text-right">Taxable Value</TableHead>
                        <TableHead className="text-right">CGST</TableHead>
                        <TableHead className="text-right">SGST</TableHead>
                        <TableHead className="text-right">IGST</TableHead>
                        <TableHead className="text-right">Total Tax</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sales.hsnSummary.map((h) => (
                        <TableRow key={`${h.hsnSacCode}-${h.taxType}-${h.ratePercent}`}>
                          <TableCell className="font-mono font-medium">{h.hsnSacCode}</TableCell>
                          <TableCell>{h.taxType}</TableCell>
                          <TableCell className="text-right font-mono">
                            {Number(h.ratePercent)}%
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(h.taxableAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(h.cgstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(h.sgstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(h.igstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-medium">
                            ₹{formatInrNumber(h.taxTotal)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-7">
            {[
              { label: "Net Taxable", value: purchases.netItcTotals.taxableAmount },
              { label: "Input CGST", value: purchases.netItcTotals.cgstInput },
              { label: "Input SGST", value: purchases.netItcTotals.sgstInput },
              { label: "Input IGST", value: purchases.netItcTotals.igstInput },
              { label: "Net Eligible ITC", value: purchases.netItcTotals.totalItc },
              { label: "Ineligible (17(5))", value: purchases.ineligibleItcTotals.total },
              { label: "Net Total", value: purchases.netItcTotals.grandTotal },
            ].map((card) => (
              <Card key={card.label}>
                <CardHeader className="pb-2">
                  <CardDescription>{card.label}</CardDescription>
                  <CardTitle className="font-mono text-base">
                    ₹{formatInrNumber(card.value)}
                  </CardTitle>
                </CardHeader>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Purchase Bills &amp; Debit Notes</CardTitle>
            </CardHeader>
            <CardContent>
              {purchases.rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
                  No posted purchase documents in this period.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Doc #</TableHead>
                        <TableHead>Vendor Bill #</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Vendor</TableHead>
                        <TableHead>GSTIN</TableHead>
                        <TableHead className="text-right">Taxable</TableHead>
                        <TableHead className="text-right">Input CGST</TableHead>
                        <TableHead className="text-right">Input SGST</TableHead>
                        <TableHead className="text-right">Input IGST</TableHead>
                        <TableHead className="text-right">Bill TDS</TableHead>
                        <TableHead className="text-right">Grand Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {purchases.rows.map((r) => (
                        <TableRow key={`${r.documentType}-${r.documentNumber}`}>
                          <TableCell className="font-mono text-xs">{r.documentNumber}</TableCell>
                          <TableCell className="text-xs">{r.vendorBillNumber ?? "—"}</TableCell>
                          <TableCell>{r.documentDate}</TableCell>
                          <TableCell>{r.vendorName}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {r.vendorGstin ?? "—"}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.taxableAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.cgstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.sgstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.igstAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.billTdsAmount)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-medium">
                            ₹{formatInrNumber(r.grandTotal)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>TDS Payable Summary</CardTitle>
              </CardHeader>
              <CardContent>
                {purchases.tdsPayableBySection.length === 0 ? (
                  <p className="text-sm text-[var(--q-ink-subtle)]">
                    No TDS payable in this period.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Section</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {purchases.tdsPayableBySection.map((t) => (
                        <TableRow key={t.section}>
                          <TableCell className="font-mono">{t.section}</TableCell>
                          <TableCell className="text-right font-mono">
                            ₹{formatInrNumber(t.amount)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>TDS Receivable Summary</CardTitle>
              </CardHeader>
              <CardContent>
                {purchases.tdsReceivableBySection.length === 0 ? (
                  <p className="text-sm text-[var(--q-ink-subtle)]">
                    No TDS receivable in this period.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Section</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {purchases.tdsReceivableBySection.map((t) => (
                        <TableRow key={t.section}>
                          <TableCell className="font-mono">{t.section}</TableCell>
                          <TableCell className="text-right font-mono">
                            ₹{formatInrNumber(t.amount)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
