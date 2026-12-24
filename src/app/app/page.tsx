import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getIndianStateName } from "@/lib/india";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  listBranches,
  listCompanies,
  listMembersAndRoles,
  listUserOrganizations,
  listWarehouses,
} from "@/modules/platform";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

const o2cLinks = [
  {
    href: "/app/sales/invoices",
    title: "GST Tax Invoices",
    desc: "Immutable sequential invoices with PDF dispatch and journal posting.",
    code: "INV",
  },
  {
    href: "/app/sales/quotations",
    title: "Quotations",
    desc: "GST-calculated proposals convertible to orders or invoices.",
    code: "QTN",
  },
  {
    href: "/app/sales/orders",
    title: "Sales Orders",
    desc: "Track confirmed customer orders through fulfilment.",
    code: "SO",
  },
  {
    href: "/app/sales/credit-notes",
    title: "Credit Notes",
    desc: "GST reversals with optional warehouse restocking.",
    code: "CN",
  },
  {
    href: "/app/sales/receipts",
    title: "Payment Receipts & TDS",
    desc: "Record customer collections with manual TDS deduction.",
    code: "RCP",
  },
];

const p2pLinks = [
  {
    href: "/app/purchases/bills",
    title: "Purchase Bills / GRN",
    desc: "AS-2 moving weighted-average stock-in, Input GST & bill-time TDS.",
    code: "BILL",
  },
  {
    href: "/app/purchases/orders",
    title: "Purchase Orders",
    desc: "Issue vendor POs with live Input GST previews.",
    code: "PO",
  },
  {
    href: "/app/purchases/debit-notes",
    title: "Debit Notes",
    desc: "Vendor adjustments and tracked goods returns.",
    code: "DN",
  },
  {
    href: "/app/purchases/payments",
    title: "Payments Made",
    desc: "Settle AP with TDS double-deduction guard.",
    code: "PAY",
  },
];

const reportLinks = [
  {
    href: "/app/accounting/opening-balances",
    title: "Opening Balances",
    desc: "Manual GL/AR/AP cutover & opening stock (OB sequence).",
  },
  {
    href: "/app/reports/trial-balance",
    title: "Trial Balance",
    desc: "Opening, period & closing Dr/Cr with GL ledger drill-down.",
  },
  {
    href: "/app/reports/profit-and-loss",
    title: "Profit & Loss",
    desc: "FY income statement derived from posted journal entries.",
  },
  {
    href: "/app/reports/balance-sheet",
    title: "Balance Sheet",
    desc: "FY-aware assets, liabilities, and equity snapshot.",
  },
  {
    href: "/app/reports/parties",
    title: "Party Ledger & Aging",
    desc: "AR/AP aging buckets and chronological party statements.",
  },
  {
    href: "/app/reports/gst",
    title: "GST & TDS Registers",
    desc: "GSTR-1/3B CSV exports, HSN summary & TDS totals.",
  },
];

const masterLinks = [
  {
    href: "/app/masters/parties",
    title: "Parties",
    desc: "Customers, vendors, GSTINs, and TDS defaults.",
  },
  {
    href: "/app/masters/items",
    title: "Items & Services",
    desc: "Unified Goods (HSN) and Services (SAC) catalog.",
  },
  {
    href: "/app/masters/tax-rates",
    title: "Tax Rates",
    desc: "Effective-dated Indian GST slabs and splits.",
  },
  {
    href: "/app/masters/gl-accounts",
    title: "Chart of Accounts",
    desc: "Seeded Indian SMB GL accounts and custom ledgers.",
  },
  {
    href: "/app/settings/pdf",
    title: "Invoice PDF Template",
    desc: "Brand color, logo, bank details, and UPI QR.",
  },
];

export default async function AppOverviewPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/sign-in");
  }
  if (!session.activeOrganizationId) {
    redirect("/select-org");
  }
  const ctx = await requireTenantContext();
  const [orgs, companies, branches, warehouses] = await Promise.all([
    listUserOrganizations(ctx.user.id),
    listCompanies(ctx),
    listBranches(ctx),
    listWarehouses(ctx),
  ]);

  const activeOrg = orgs.find((o) => o.organizationId === ctx.organizationId);
  const primaryCompany = companies[0];
  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const fyLabel = getIndianFinancialYearLabel(new Date());
  const hasInventory = primaryCompany?.moduleFlags?.inventory === true;

  let memberCount: number | null = null;
  if (ctx.permissions.includes("member:read")) {
    const memberData = await listMembersAndRoles(ctx);
    memberCount = memberData.members.length;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D6CEBE] pb-5">
        <div className="space-y-1">
          <h1 className="font-[family-name:var(--font-inter-tight)] text-3xl font-semibold tracking-[-0.025em] text-[#182026]">
            {activeOrg?.name ?? "Workspace Overview"}
          </h1>
          <p className="text-sm text-[#4A555C]">
            {primaryCompany?.legalName ?? "No company configured"}
            {primaryCompany?.pan ? (
              <>
                {" "}
                · PAN{" "}
                <span className="font-mono text-[13px] font-medium text-[#182026]">
                  {primaryCompany.pan}
                </span>
              </>
            ) : null}{" "}
            · FY <span className="font-mono text-[13px] font-medium text-[#182026]">{fyLabel}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/app/reports/gst">GST Registers</Link>
          </Button>
          <Button asChild>
            <Link href="/app/sales/invoices">
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Tax Invoice
            </Link>
          </Button>
        </div>
      </div>

      <section
        aria-label="Workspace structure summary"
        className="grid grid-cols-2 divide-y divide-[#D6CEBE] overflow-hidden rounded-lg border border-[#D6CEBE] bg-[#FCFBF8] lg:grid-cols-4 lg:divide-x lg:divide-y-0"
      >
        <div className="p-4 sm:p-5">
          <p className="text-[11px] font-semibold tracking-wider text-[#5F6A72] uppercase">
            Legal Entities
          </p>
          <p className="mt-2 font-[family-name:var(--font-inter-tight)] text-2xl font-semibold tracking-tight text-[#182026]">
            {companies.length}
          </p>
          <p className="mt-1 text-xs text-[#4A555C]">PAN-scoped companies</p>
        </div>
        <div className="border-l border-[#D6CEBE] p-4 sm:p-5 lg:border-l-0">
          <p className="text-[11px] font-semibold tracking-wider text-[#5F6A72] uppercase">
            Branches &amp; GSTINs
          </p>
          <p className="mt-2 font-[family-name:var(--font-inter-tight)] text-2xl font-semibold tracking-tight text-[#182026]">
            {branches.length}
          </p>
          <p className="mt-1 text-xs text-[#4A555C]">State registrations</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-[11px] font-semibold tracking-wider text-[#5F6A72] uppercase">
            Warehouses
          </p>
          <p className="mt-2 font-[family-name:var(--font-inter-tight)] text-2xl font-semibold tracking-tight text-[#182026]">
            {warehouses.length}
          </p>
          <p className="mt-1 text-xs text-[#4A555C]">
            {hasInventory ? "Stock ledger enabled" : "Hidden in Services mode"}
          </p>
        </div>
        <div className="border-l border-[#D6CEBE] p-4 sm:p-5 lg:border-l-0">
          <p className="text-[11px] font-semibold tracking-wider text-[#5F6A72] uppercase">
            Team Members
          </p>
          <p className="mt-2 font-[family-name:var(--font-inter-tight)] text-2xl font-semibold tracking-tight text-[#182026]">
            {memberCount ?? "—"}
          </p>
          <p className="mt-1 text-xs text-[#4A555C]">RBAC-scoped seats</p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[#E3DCD0] pb-3.5">
              <div>
                <CardTitle>Order-to-Cash (Sales)</CardTitle>
                <CardDescription className="text-xs">
                  Sequential GST billing, reversals, and TDS-aware receipts.
                </CardDescription>
              </div>
              <Badge variant="success">Active</Badge>
            </CardHeader>
            <CardContent className="divide-y divide-[#EAE4D8] p-0">
              {o2cLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-[#F6F3EC]/80"
                >
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="w-10 shrink-0 rounded-[3px] border border-[#D6CEBE] bg-[#EFEAE0] py-0.5 text-center font-mono text-[10px] font-semibold text-[#33414C]">
                      {item.code}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#182026] group-hover:text-[#B44C2A]">
                        {item.title}
                      </p>
                      <p className="truncate text-xs text-[#5F6A72]">{item.desc}</p>
                    </div>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[#8C8270] transition-transform group-hover:translate-x-0.5 group-hover:text-[#B44C2A]"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[#E3DCD0] pb-3.5">
              <div>
                <CardTitle>Procure-to-Pay (Purchases)</CardTitle>
                <CardDescription className="text-xs">
                  Vendor POs, goods receipts, Input GST, and AP settlement.
                </CardDescription>
              </div>
              <Badge variant="secondary">Active</Badge>
            </CardHeader>
            <CardContent className="divide-y divide-[#EAE4D8] p-0">
              {p2pLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-[#F6F3EC]/80"
                >
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="w-10 shrink-0 rounded-[3px] border border-[#D6CEBE] bg-[#EFEAE0] py-0.5 text-center font-mono text-[10px] font-semibold text-[#33414C]">
                      {item.code}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#182026] group-hover:text-[#B44C2A]">
                        {item.title}
                      </p>
                      <p className="truncate text-xs text-[#5F6A72]">{item.desc}</p>
                    </div>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[#8C8270] transition-transform group-hover:translate-x-0.5 group-hover:text-[#B44C2A]"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader className="border-b border-[#E3DCD0] pb-3.5">
              <CardTitle>Default Branch Registration</CardTitle>
              <CardDescription className="text-xs">
                Primary GSTIN and Place of Supply origin.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5 pt-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#182026]">
                  {defaultBranch
                    ? `${defaultBranch.name} (${defaultBranch.code})`
                    : "Not configured"}
                </p>
                {defaultBranch ? (
                  <>
                    <p className="text-xs text-[#4A555C]">
                      State: {defaultBranch.stateCode} —{" "}
                      {getIndianStateName(defaultBranch.stateCode) ?? "Unknown"}
                    </p>
                    <p className="font-mono text-xs text-[#182026]">
                      {defaultBranch.gstin ?? "Unregistered"}
                    </p>
                  </>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {primaryCompany?.moduleFlags?.inventory ? (
                  <Badge variant="success">Trading / Inventory</Badge>
                ) : null}
                {primaryCompany?.moduleFlags?.services ? (
                  <Badge variant="default">Services / Agencies</Badge>
                ) : null}
              </div>
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link href="/app/settings/branches">Manage Branches &amp; GSTINs</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[#E3DCD0] pb-3.5">
              <CardTitle>Accounting &amp; Reports</CardTitle>
              <CardDescription className="text-xs">
                Balanced double-entry statements and GST exports.
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-[#EAE4D8] p-0">
              {reportLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-[#F6F3EC]/80"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#182026] group-hover:text-[#B44C2A]">
                      {item.title}
                    </p>
                    <p className="truncate text-xs text-[#5F6A72]">{item.desc}</p>
                  </div>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-[#8C8270] group-hover:text-[#B44C2A]"
                    aria-hidden="true"
                  />
                </Link>
              ))}
              {hasInventory ? (
                <Link
                  href="/app/reports/stock"
                  className="group flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-[#F6F3EC]/80"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#182026] group-hover:text-[#B44C2A]">
                      Stock Summary &amp; Ledger
                    </p>
                    <p className="truncate text-xs text-[#5F6A72]">
                      Weighted-average valuation &amp; append-only movements.
                    </p>
                  </div>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-[#8C8270] group-hover:text-[#B44C2A]"
                    aria-hidden="true"
                  />
                </Link>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[#E3DCD0] pb-3.5">
              <CardTitle>Masters &amp; Templates</CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-[#EAE4D8] p-0">
              {masterLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-[#F6F3EC]/80"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#182026] group-hover:text-[#B44C2A]">
                      {item.title}
                    </p>
                    <p className="truncate text-xs text-[#5F6A72]">{item.desc}</p>
                  </div>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-[#8C8270] group-hover:text-[#B44C2A]"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
