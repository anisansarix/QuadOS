import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Plus } from "lucide-react";

import { CompanySelector } from "@/components/masters/CompanySelector";
import { PurchaseStatusBadge } from "@/components/purchases/PurchaseStatusBadge";
import { SalesStatusBadge } from "@/components/sales/SalesStatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getIndianStateName } from "@/lib/india";
import { formatInrNumber, toDecimal } from "@/lib/money";
import { formatIstDate, getIndianFinancialYearLabel } from "@/lib/time";
import { listParties } from "@/modules/masters";
import {
  listBranches,
  listCompanies,
  listMembersAndRoles,
  listUserOrganizations,
  listWarehouses,
} from "@/modules/platform";
import { listPurchaseBills, listPurchaseOrders } from "@/modules/purchases";
import { getPartyAgingReport, getStockSummary } from "@/modules/reports";
import { listInvoices, listQuotations } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function AppOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) {
    redirect("/sign-in");
  }
  if (!session.activeOrganizationId) {
    redirect("/select-org");
  }
  const ctx = await requireTenantContext();
  const { companyId } = await searchParams;
  const [orgs, companies] = await Promise.all([
    listUserOrganizations(ctx.user.id),
    listCompanies(ctx),
  ]);

  const activeOrg = orgs.find((o) => o.organizationId === ctx.organizationId);
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];
  const companyQuery = selectedCompany ? `companyId=${selectedCompany.id}` : "";

  const [branches, warehouses] = await Promise.all([
    listBranches(ctx, selectedCompany?.id),
    listWarehouses(ctx, selectedCompany?.id),
  ]);

  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const fyLabel = getIndianFinancialYearLabel(new Date());
  const todayIst = formatIstDate(new Date());
  const hasInventory = selectedCompany?.moduleFlags?.inventory === true;

  const canReadSales = ctx.permissions.includes("sales:read");
  const canReadPurchases = ctx.permissions.includes("purchase:read");
  const canReadReports = ctx.permissions.includes("report:read");
  const canReadParties = ctx.permissions.includes("party:read");
  const canReadMembers = ctx.permissions.includes("member:read");
  const canReadCompany = ctx.permissions.includes("company:read");

  const [
    memberData,
    invoices,
    quotations,
    purchaseBills,
    purchaseOrders,
    parties,
    arAging,
    apAging,
    stockSummary,
  ] = await Promise.all([
    canReadMembers ? listMembersAndRoles(ctx) : Promise.resolve(null),
    selectedCompany && canReadSales
      ? listInvoices(ctx, { companyId: selectedCompany.id })
      : Promise.resolve([]),
    selectedCompany && canReadSales
      ? listQuotations(ctx, { companyId: selectedCompany.id })
      : Promise.resolve([]),
    selectedCompany && canReadPurchases
      ? listPurchaseBills(ctx, { companyId: selectedCompany.id })
      : Promise.resolve([]),
    selectedCompany && canReadPurchases
      ? listPurchaseOrders(ctx, { companyId: selectedCompany.id })
      : Promise.resolve([]),
    selectedCompany && canReadParties
      ? listParties(ctx, { companyId: selectedCompany.id })
      : Promise.resolve([]),
    selectedCompany && canReadReports
      ? getPartyAgingReport(ctx, {
          companyId: selectedCompany.id,
          direction: "AR",
          asOfDate: todayIst,
        })
      : Promise.resolve(null),
    selectedCompany && canReadReports
      ? getPartyAgingReport(ctx, {
          companyId: selectedCompany.id,
          direction: "AP",
          asOfDate: todayIst,
        })
      : Promise.resolve(null),
    selectedCompany && canReadReports && hasInventory
      ? getStockSummary(ctx, { companyId: selectedCompany.id })
      : Promise.resolve(null),
  ]);

  const memberCount = memberData?.members.length ?? null;
  const partyNameById = new Map(parties.map((p) => [p.id, p.name]));

  // Exact decimal sales/purchase KPI rollups for the current FY
  let fySalesPosted = toDecimal(0);
  let draftInvoicesCount = 0;
  let openInvoicesCount = 0;
  for (const inv of invoices) {
    if (inv.status === "DRAFT") draftInvoicesCount += 1;
    if (inv.status === "POSTED") {
      if (inv.financialYear === fyLabel) {
        fySalesPosted = fySalesPosted.plus(inv.grandTotal);
      }
      if (toDecimal(inv.balanceDue).gt(0)) {
        openInvoicesCount += 1;
      }
    }
  }

  let fyPurchasesPosted = toDecimal(0);
  let draftBillsCount = 0;
  let openBillsCount = 0;
  for (const bill of purchaseBills) {
    if (bill.status === "DRAFT") draftBillsCount += 1;
    if (bill.status === "POSTED") {
      if (bill.financialYear === fyLabel) {
        fyPurchasesPosted = fyPurchasesPosted.plus(bill.grandTotal);
      }
      if (toDecimal(bill.balanceDue).gt(0)) {
        openBillsCount += 1;
      }
    }
  }

  const openQuotationsCount = quotations.filter(
    (q) => q.status === "DRAFT" || q.status === "SENT",
  ).length;
  const openPoCount = purchaseOrders.filter(
    (po) => po.status === "DRAFT" || po.status === "CONFIRMED",
  ).length;

  const arTotal = arAging ? toDecimal(arAging.totals.totalOutstanding) : toDecimal(0);
  const arOverdue = arAging
    ? toDecimal(arAging.totals.days1To30)
        .plus(arAging.totals.days31To60)
        .plus(arAging.totals.days61To90)
        .plus(arAging.totals.days90Plus)
    : toDecimal(0);

  const apTotal = apAging ? toDecimal(apAging.totals.totalOutstanding) : toDecimal(0);
  const apOverdue = apAging
    ? toDecimal(apAging.totals.days1To30)
        .plus(apAging.totals.days31To60)
        .plus(apAging.totals.days61To90)
        .plus(apAging.totals.days90Plus)
    : toDecimal(0);

  const recentInvoices = invoices.slice(0, 6);
  const recentBills = purchaseBills.slice(0, 5);

  const focusQueues = [
    {
      href: `/app/sales/invoices?status=DRAFT${companyQuery ? `&${companyQuery}` : ""}`,
      code: "INV",
      title: "Draft Invoices",
      stat: `${draftInvoicesCount} pending`,
      note:
        openQuotationsCount > 0 ? `${openQuotationsCount} open quotations` : "Ready to finalize",
      show: canReadSales,
    },
    {
      href: `/app/purchases/bills?status=DRAFT${companyQuery ? `&${companyQuery}` : ""}`,
      code: "BILL",
      title: "Draft Purchase Bills",
      stat: `${draftBillsCount} pending`,
      note: openPoCount > 0 ? `${openPoCount} active vendor POs` : "Review Input GST",
      show: canReadPurchases,
    },
    {
      href: `/app/reports/gst${companyQuery ? `?${companyQuery}` : ""}`,
      code: "GST",
      title: "GST & TDS Registers",
      stat: "GSTR-1 / 3B",
      note: "Export CSV & HSN summary",
      show: canReadReports,
    },
  ].filter((m) => m.show);

  const agingBuckets = arAging
    ? [
        { label: "Current", value: toDecimal(arAging.totals.current), tone: "bg-[#1B6B63]" },
        {
          label: "1–30d overdue",
          value: toDecimal(arAging.totals.days1To30),
          tone: "bg-[#D99B26]",
        },
        {
          label: "31–60d overdue",
          value: toDecimal(arAging.totals.days31To60),
          tone: "bg-[#C77225]",
        },
        {
          label: "61–90d overdue",
          value: toDecimal(arAging.totals.days61To90),
          tone: "bg-[var(--q-accent)]",
        },
        {
          label: "90+d overdue",
          value: toDecimal(arAging.totals.days90Plus),
          tone: "bg-[#9B2626]",
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--q-border)] pb-5">
        <div className="space-y-1">
          <h1 className="font-[family-name:var(--q-font-display)] text-3xl font-semibold tracking-[-0.025em] text-[var(--q-ink)]">
            {activeOrg?.name ?? "Workspace Overview"}
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            {selectedCompany?.legalName ?? "No company configured"}
            {selectedCompany?.pan ? (
              <>
                {" "}
                · PAN{" "}
                <span className="font-mono text-[13px] font-medium text-[var(--q-ink)]">
                  {selectedCompany.pan}
                </span>
              </>
            ) : null}{" "}
            ·{" "}
            <span className="font-mono text-[13px] font-medium text-[var(--q-ink)]">{fyLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {companies.length > 1 && selectedCompany ? (
            <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
          ) : null}
          {canReadSales ? (
            <Button asChild variant="outline">
              <Link href={`/app/sales/receipts${companyQuery ? `?${companyQuery}` : ""}`}>
                Record Receipt
              </Link>
            </Button>
          ) : null}
          {canReadSales ? (
            <Button asChild>
              <Link href={`/app/sales/invoices${companyQuery ? `?${companyQuery}` : ""}`}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Tax Invoice
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <section
        aria-label="Key financial metrics"
        className="grid grid-cols-1 gap-px overflow-hidden rounded-[var(--q-radius-card)] border border-[var(--q-border)] bg-[var(--q-border)] sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="bg-[var(--q-surface)] p-4 sm:p-5">
          <p className="text-[11px] font-semibold tracking-wider text-[var(--q-ink-subtle)] uppercase">
            Receivables (AR)
          </p>
          <p className="mt-2 font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            {arAging ? `₹${formatInrNumber(arTotal)}` : "—"}
          </p>
          {arAging ? (
            <Link
              href={`/app/reports/parties${companyQuery ? `?${companyQuery}` : ""}`}
              className={`mt-1 inline-block text-xs font-medium hover:underline ${
                arOverdue.gt(0) ? "text-[var(--q-accent-hover)]" : "text-[#15534C]"
              }`}
            >
              {arOverdue.gt(0)
                ? `₹${formatInrNumber(arOverdue)} overdue →`
                : openInvoicesCount > 0
                  ? `${openInvoicesCount} open, all current`
                  : "No overdue receivables"}
            </Link>
          ) : (
            <p className="mt-1 text-xs text-[var(--q-ink-subtle)]">Restricted by role</p>
          )}
        </div>

        <div className="bg-[var(--q-surface)] p-4 sm:p-5">
          <p className="text-[11px] font-semibold tracking-wider text-[var(--q-ink-subtle)] uppercase">
            Payables (AP)
          </p>
          <p className="mt-2 font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            {apAging ? `₹${formatInrNumber(apTotal)}` : "—"}
          </p>
          {apAging ? (
            <Link
              href={`/app/purchases/bills${companyQuery ? `?${companyQuery}` : ""}`}
              className={`mt-1 inline-block text-xs font-medium hover:underline ${
                apOverdue.gt(0) ? "text-[var(--q-accent-hover)]" : "text-[var(--q-ink-muted)]"
              }`}
            >
              {apOverdue.gt(0)
                ? `₹${formatInrNumber(apOverdue)} overdue →`
                : `${openBillsCount} open bill${openBillsCount === 1 ? "" : "s"}`}
            </Link>
          ) : (
            <p className="mt-1 text-xs text-[var(--q-ink-subtle)]">Restricted by role</p>
          )}
        </div>

        <div className="bg-[var(--q-surface)] p-4 sm:p-5">
          <p className="text-[11px] font-semibold tracking-wider text-[var(--q-ink-subtle)] uppercase">
            Sales Posted ({fyLabel})
          </p>
          <p className="mt-2 font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            {canReadSales ? `₹${formatInrNumber(fySalesPosted)}` : "—"}
          </p>
          {canReadSales ? (
            <Link
              href={`/app/sales/invoices${
                draftInvoicesCount > 0
                  ? `?status=DRAFT${companyQuery ? `&${companyQuery}` : ""}`
                  : companyQuery
                    ? `?${companyQuery}`
                    : ""
              }`}
              className="mt-1 inline-block text-xs text-[var(--q-ink-muted)] hover:text-[var(--q-accent)] hover:underline"
            >
              {draftInvoicesCount > 0
                ? `${draftInvoicesCount} draft awaiting post →`
                : `${invoices.length} invoice${invoices.length === 1 ? "" : "s"} total`}
            </Link>
          ) : (
            <p className="mt-1 text-xs text-[var(--q-ink-subtle)]">Restricted by role</p>
          )}
        </div>

        <div className="bg-[var(--q-surface)] p-4 sm:p-5">
          {hasInventory && stockSummary ? (
            <>
              <p className="text-[11px] font-semibold tracking-wider text-[var(--q-ink-subtle)] uppercase">
                Stock Valuation
              </p>
              <p className="mt-2 font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
                ₹{formatInrNumber(stockSummary.totalValuation)}
              </p>
              <Link
                href={`/app/reports/stock${companyQuery ? `?${companyQuery}` : ""}`}
                className="mt-1 inline-block text-xs text-[var(--q-ink-muted)] hover:text-[var(--q-accent)] hover:underline"
              >
                <abbr
                  title="Accounting Standard 2 moving weighted-average cost"
                  className="no-underline"
                >
                  AS-2 weighted avg
                </abbr>{" "}
                · {warehouses.length} WH
              </Link>
            </>
          ) : (
            <>
              <p className="text-[11px] font-semibold tracking-wider text-[var(--q-ink-subtle)] uppercase">
                Purchases ({fyLabel})
              </p>
              <p className="mt-2 font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
                {canReadPurchases ? `₹${formatInrNumber(fyPurchasesPosted)}` : "—"}
              </p>
              {canReadPurchases ? (
                <Link
                  href={`/app/purchases/bills${
                    draftBillsCount > 0
                      ? `?status=DRAFT${companyQuery ? `&${companyQuery}` : ""}`
                      : companyQuery
                        ? `?${companyQuery}`
                        : ""
                  }`}
                  className="mt-1 inline-block text-xs text-[var(--q-ink-muted)] hover:text-[var(--q-accent)] hover:underline"
                >
                  {draftBillsCount > 0
                    ? `${draftBillsCount} draft bill${draftBillsCount === 1 ? "" : "s"} →`
                    : `${purchaseBills.length} bill${purchaseBills.length === 1 ? "" : "s"} total`}
                </Link>
              ) : (
                <p className="mt-1 text-xs text-[var(--q-ink-subtle)]">Restricted by role</p>
              )}
            </>
          )}
        </div>
      </section>

      {focusQueues.length > 0 ? (
        <section aria-label="Action queues" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {focusQueues.map((mod) => (
            <Link
              key={mod.href}
              href={mod.href}
              className="group flex items-center justify-between gap-4 rounded-[var(--q-radius-card)] border border-[var(--q-border)] bg-[var(--q-surface)] px-4 py-3.5 transition-colors hover:border-[var(--q-accent)] hover:bg-[var(--q-surface-muted)]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="w-11 shrink-0 rounded-[3px] border border-[var(--q-border)] bg-[var(--q-surface-muted)] py-0.5 text-center font-mono text-[10px] font-semibold text-[var(--q-ink-muted)]">
                  {mod.code}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--q-ink)] group-hover:text-[var(--q-accent)]">
                    {mod.title}
                  </p>
                  <p className="truncate text-xs text-[var(--q-ink-subtle)]">
                    <span className="font-mono font-medium text-[#15534C]">{mod.stat}</span> ·{" "}
                    {mod.note}
                  </p>
                </div>
              </div>
              <ArrowRight
                className="h-4 w-4 shrink-0 text-[var(--q-ink-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--q-accent)]"
                aria-hidden="true"
              />
            </Link>
          ))}
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.65fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[var(--q-border-subtle)] pb-3.5">
              <div>
                <CardTitle>Recent Tax Invoices</CardTitle>
                <CardDescription className="text-xs">
                  Latest sequential GST sales invoices and balances due.
                </CardDescription>
              </div>
              {canReadSales ? (
                <Link
                  href={`/app/sales/invoices${companyQuery ? `?${companyQuery}` : ""}`}
                  className="text-xs font-semibold text-[var(--q-accent)] hover:underline"
                >
                  View all →
                </Link>
              ) : null}
            </CardHeader>
            <CardContent className="p-0">
              {recentInvoices.length === 0 ? (
                <div className="flex flex-col items-start justify-between gap-3 px-5 py-6 sm:flex-row sm:items-center">
                  <p className="text-sm text-[var(--q-ink-subtle)]">
                    No tax invoices created yet for this company.
                  </p>
                  {canReadSales ? (
                    <Button asChild size="sm">
                      <Link href={`/app/sales/invoices${companyQuery ? `?${companyQuery}` : ""}`}>
                        Create first invoice
                      </Link>
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-[var(--q-border)] bg-[var(--q-surface-muted)] text-[10px] font-semibold tracking-wider text-[var(--q-ink-muted)] uppercase">
                      <tr>
                        <th className="px-4 py-[var(--q-cell-py)]">Invoice</th>
                        <th className="px-3 py-[var(--q-cell-py)]">Customer</th>
                        <th className="px-3 py-[var(--q-cell-py)]">Status</th>
                        <th className="px-3 py-[var(--q-cell-py)] text-right">Total</th>
                        <th className="hidden px-4 py-[var(--q-cell-py)] text-right sm:table-cell">
                          Balance Due
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--q-border-subtle)]">
                      {recentInvoices.map((inv) => {
                        const bal = toDecimal(inv.balanceDue);
                        const label = inv.invoiceNumber ?? `Draft · ${inv.invoiceDate}`;
                        return (
                          <tr
                            key={inv.id}
                            className="transition-colors hover:bg-[var(--q-canvas)]/80"
                          >
                            <td className="px-4 py-[var(--q-cell-py)]">
                              <Link
                                href={`/app/sales/invoices/${inv.id}`}
                                className="font-mono font-medium whitespace-nowrap text-[var(--q-ink)] hover:text-[var(--q-accent)] hover:underline"
                              >
                                {label}
                              </Link>
                            </td>
                            <td className="px-3 py-[var(--q-cell-py)] text-[var(--q-ink)]">
                              <span className="block max-w-[160px] truncate">
                                {canReadParties
                                  ? (partyNameById.get(inv.customerId) ?? "Customer")
                                  : "Hidden (permission)"}
                              </span>
                            </td>
                            <td className="px-3 py-[var(--q-cell-py)]">
                              <SalesStatusBadge status={inv.status} />
                            </td>
                            <td className="px-3 py-[var(--q-cell-py)] text-right font-mono font-medium whitespace-nowrap text-[var(--q-ink)]">
                              ₹{formatInrNumber(inv.grandTotal)}
                            </td>
                            <td
                              className={`hidden px-4 py-[var(--q-cell-py)] text-right font-mono whitespace-nowrap sm:table-cell ${
                                inv.status === "POSTED" && bal.gt(0)
                                  ? "font-medium text-[var(--q-accent-hover)]"
                                  : "text-[var(--q-ink-subtle)]"
                              }`}
                            >
                              {inv.status === "POSTED"
                                ? bal.gt(0)
                                  ? `₹${formatInrNumber(bal)}`
                                  : "Settled"
                                : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[var(--q-border-subtle)] pb-3.5">
              <div>
                <CardTitle>Recent Purchase Bills</CardTitle>
                <CardDescription className="text-xs">
                  Vendor bills, Input GST capture, and payable status.
                </CardDescription>
              </div>
              {canReadPurchases ? (
                <Link
                  href={`/app/purchases/bills${companyQuery ? `?${companyQuery}` : ""}`}
                  className="text-xs font-semibold text-[var(--q-accent)] hover:underline"
                >
                  View all →
                </Link>
              ) : null}
            </CardHeader>
            <CardContent className="p-0">
              {recentBills.length === 0 ? (
                <div className="flex flex-col items-start justify-between gap-3 px-5 py-6 sm:flex-row sm:items-center">
                  <p className="text-sm text-[var(--q-ink-subtle)]">
                    No purchase bills recorded yet for this company.
                  </p>
                  {canReadPurchases ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/app/purchases/bills${companyQuery ? `?${companyQuery}` : ""}`}>
                        Record purchase bill
                      </Link>
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-[var(--q-border)] bg-[var(--q-surface-muted)] text-[10px] font-semibold tracking-wider text-[var(--q-ink-muted)] uppercase">
                      <tr>
                        <th className="px-4 py-[var(--q-cell-py)]">Bill</th>
                        <th className="px-3 py-[var(--q-cell-py)]">Vendor</th>
                        <th className="px-3 py-[var(--q-cell-py)]">Status</th>
                        <th className="px-3 py-[var(--q-cell-py)] text-right">Total</th>
                        <th className="hidden px-4 py-[var(--q-cell-py)] text-right sm:table-cell">
                          Balance Due
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--q-border-subtle)]">
                      {recentBills.map((bill) => {
                        const bal = toDecimal(bill.balanceDue);
                        const label =
                          bill.billNumber ?? bill.vendorBillNumber ?? `Draft · ${bill.billDate}`;
                        return (
                          <tr
                            key={bill.id}
                            className="transition-colors hover:bg-[var(--q-canvas)]/80"
                          >
                            <td className="px-4 py-[var(--q-cell-py)]">
                              <Link
                                href={`/app/purchases/bills/${bill.id}`}
                                className="font-mono font-medium whitespace-nowrap text-[var(--q-ink)] hover:text-[var(--q-accent)] hover:underline"
                              >
                                {label}
                              </Link>
                            </td>
                            <td className="px-3 py-[var(--q-cell-py)] text-[var(--q-ink)]">
                              <span className="block max-w-[160px] truncate">
                                {canReadParties
                                  ? (partyNameById.get(bill.vendorId) ?? "Vendor")
                                  : "Hidden (permission)"}
                              </span>
                            </td>
                            <td className="px-3 py-[var(--q-cell-py)]">
                              <PurchaseStatusBadge status={bill.status} />
                            </td>
                            <td className="px-3 py-[var(--q-cell-py)] text-right font-mono font-medium whitespace-nowrap text-[var(--q-ink)]">
                              ₹{formatInrNumber(bill.grandTotal)}
                            </td>
                            <td
                              className={`hidden px-4 py-[var(--q-cell-py)] text-right font-mono whitespace-nowrap sm:table-cell ${
                                bill.status === "POSTED" && bal.gt(0)
                                  ? "font-medium text-[var(--q-accent-hover)]"
                                  : "text-[var(--q-ink-subtle)]"
                              }`}
                            >
                              {bill.status === "POSTED"
                                ? bal.gt(0)
                                  ? `₹${formatInrNumber(bal)}`
                                  : "Settled"
                                : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[var(--q-border-subtle)] pb-3.5">
              <div>
                <CardTitle>Receivables Aging</CardTitle>
                <CardDescription className="text-xs">As of {todayIst} (IST)</CardDescription>
              </div>
              {canReadReports ? (
                <Link
                  href={`/app/reports/parties${companyQuery ? `?${companyQuery}` : ""}`}
                  className="text-xs font-semibold text-[var(--q-accent)] hover:underline"
                >
                  Details →
                </Link>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {!arAging ? (
                <p className="text-xs text-[var(--q-ink-subtle)]">Restricted by role.</p>
              ) : arTotal.eq(0) ? (
                <p className="text-xs text-[var(--q-ink-subtle)]">
                  No open receivables. Posted unpaid invoices will appear here automatically.
                </p>
              ) : (
                agingBuckets.map((bucket) => {
                  const pct = arTotal.gt(0)
                    ? Math.round(bucket.value.dividedBy(arTotal).times(100).toNumber())
                    : 0;
                  return (
                    <div key={bucket.label} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="text-[var(--q-ink-muted)]">{bucket.label}</span>
                        <span className="font-mono font-medium text-[var(--q-ink)]">
                          ₹{formatInrNumber(bucket.value)}{" "}
                          <span className="text-[10px] text-[var(--q-ink-subtle)]">({pct}%)</span>
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${bucket.label}: ${pct}% of receivables`}
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--q-surface-muted)]"
                      >
                        <div
                          className={`h-full rounded-full ${bucket.tone}`}
                          style={{ width: `${Math.max(pct, bucket.value.gt(0) ? 2 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[var(--q-border-subtle)] pb-3.5">
              <CardTitle>Active Branch &amp; Setup</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              <div>
                <p className="font-semibold text-[var(--q-ink)]">
                  {defaultBranch
                    ? `${defaultBranch.name} (${defaultBranch.code})`
                    : "Not configured"}
                </p>
                {defaultBranch ? (
                  <p className="mt-0.5 text-[var(--q-ink-muted)]">
                    {defaultBranch.stateCode} —{" "}
                    {getIndianStateName(defaultBranch.stateCode) ?? "Unknown"} ·{" "}
                    <span className="font-mono text-[var(--q-ink)]">
                      {defaultBranch.gstin ?? "Unregistered"}
                    </span>
                  </p>
                ) : null}
              </div>
              <div className="grid grid-cols-4 divide-x divide-[var(--q-border-subtle)] rounded-[var(--q-radius)] border border-[var(--q-border-subtle)] bg-[var(--q-canvas)] py-2 text-center">
                <div>
                  <p className="font-mono text-sm font-semibold text-[var(--q-ink)]">
                    {companies.length}
                  </p>
                  <p className="text-[10px] text-[var(--q-ink-subtle)]">Co.</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-[var(--q-ink)]">
                    {branches.length}
                  </p>
                  <p className="text-[10px] text-[var(--q-ink-subtle)]">Branch</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-[var(--q-ink)]">
                    {warehouses.length}
                  </p>
                  <p className="text-[10px] text-[var(--q-ink-subtle)]">WH</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-[var(--q-ink)]">
                    {memberCount ?? "—"}
                  </p>
                  <p className="text-[10px] text-[var(--q-ink-subtle)]">Team</p>
                </div>
              </div>
              {canReadCompany ? (
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link href="/app/settings/branches">Manage Branches &amp; GSTINs</Link>
                </Button>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
