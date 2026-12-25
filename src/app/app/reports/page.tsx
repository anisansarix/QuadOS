import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIstDate, getIndianFinancialYearLabel } from "@/lib/time";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function ReportsHubPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("report:read")) redirect("/app");

  const today = formatIstDate(new Date());
  const fyLabel = getIndianFinancialYearLabel(today);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Reports Hub
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Real-time financial, party aging, Indian GST/TDS, and inventory valuation reports.
          </p>
        </div>
        <Badge variant="outline">{fyLabel}</Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          {
            href: "/app/reports/profit-and-loss",
            title: "Profit & Loss Statement",
            desc: "Operating Revenue, Direct Expenses, Gross Profit, Operating Expenses & Net Profit with CSV export.",
          },
          {
            href: "/app/reports/balance-sheet",
            title: "Balance Sheet",
            desc: "Indian FY-aware Assets, Liabilities & Equity splitting Prior Periods Earnings and Current FY Net Profit.",
          },
          {
            href: "/app/reports/trial-balance",
            title: "Trial Balance & GL Ledger",
            desc: "Opening, period, and closing Dr/Cr balances with account-level running ledger drill-down.",
          },
          {
            href: "/app/reports/parties",
            title: "Party Ledger & AR/AP Aging",
            desc: "Chronological customer/vendor AR & AP statements plus overdue aging buckets (Current to 90+ days).",
          },
          {
            href: "/app/reports/gst",
            title: "GST & TDS Registers",
            desc: "GSTR-1/3B data-export ready Sales & Purchase registers, HSN/SAC summary, TDS totals, and safe CSV downloads.",
          },
          {
            href: "/app/reports/stock",
            title: "Stock Summary & Ledger",
            desc: "AS-2 weighted-average valuation reconciled with Inventory GL plus append-only movement history.",
          },
        ].map((item) => (
          <Link key={item.href} href={item.href} className="block">
            <Card className="h-full transition-colors hover:border-[var(--q-border)]">
              <CardHeader>
                <CardTitle className="text-base">{item.title}</CardTitle>
                <CardDescription className="text-sm">{item.desc}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
