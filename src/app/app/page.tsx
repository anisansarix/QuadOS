import Link from "next/link";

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
import { redirect } from "next/navigation";

import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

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

  let memberCount: number | null = null;
  if (ctx.permissions.includes("member:read")) {
    const memberData = await listMembersAndRoles(ctx);
    memberCount = memberData.members.length;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
            {activeOrg?.name ?? "Workspace Overview"}
          </h1>
          <p className="text-sm text-neutral-600">
            {primaryCompany?.legalName ?? "No company configured"}
            {primaryCompany?.pan ? ` • PAN ${primaryCompany.pan}` : ""} • Current Indian FY:{" "}
            <span className="font-medium text-neutral-900">{fyLabel}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {primaryCompany?.moduleFlags?.inventory ? (
            <Badge variant="success">Trading / Inventory</Badge>
          ) : null}
          {primaryCompany?.moduleFlags?.services ? (
            <Badge variant="default">Services / Agencies</Badge>
          ) : null}
          <Badge variant="outline">{fyLabel}</Badge>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Companies</CardDescription>
            <CardTitle className="text-2xl">{companies.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Branches &amp; GSTINs</CardDescription>
            <CardTitle className="text-2xl">{branches.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Warehouses</CardDescription>
            <CardTitle className="text-2xl">{warehouses.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Members</CardDescription>
            <CardTitle className="text-2xl">{memberCount ?? "—"}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Default Branch Registration</CardTitle>
          <CardDescription>Primary GSTIN and Place of Supply origin.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 text-sm">
            <p className="font-medium text-neutral-950">
              {defaultBranch ? `${defaultBranch.name} (${defaultBranch.code})` : "Not configured"}
            </p>
            {defaultBranch ? (
              <p className="text-neutral-600">
                State: {defaultBranch.stateCode} —{" "}
                {getIndianStateName(defaultBranch.stateCode) ?? "Unknown"}
                {defaultBranch.gstin ? ` • GSTIN ${defaultBranch.gstin}` : " • Unregistered"}
              </p>
            ) : null}
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/app/settings/branches">Manage Branches</Link>
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-sm font-medium tracking-wide text-neutral-500 uppercase">
          Masters (Active)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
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
          ].map((item) => (
            <Link key={item.href} href={item.href} className="block">
              <Card className="h-full transition-colors hover:border-neutral-400">
                <CardHeader>
                  <CardTitle className="text-sm">{item.title}</CardTitle>
                  <CardDescription className="text-xs">{item.desc}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-medium tracking-wide text-neutral-500 uppercase">
          Sales &amp; Order-to-Cash (Active)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              href: "/app/sales/quotations",
              title: "Quotations",
              desc: "GST-calculated proposals convertible to orders or invoices.",
            },
            {
              href: "/app/sales/orders",
              title: "Sales Orders",
              desc: "Track confirmed customer orders and convert to tax invoices.",
            },
            {
              href: "/app/sales/invoices",
              title: "GST Tax Invoices",
              desc: "Immutable sequential invoices with PDF download & ledger posting.",
            },
            {
              href: "/app/sales/credit-notes",
              title: "Credit Notes",
              desc: "Post GST reversals with optional warehouse restocking.",
            },
            {
              href: "/app/sales/receipts",
              title: "Receipts & TDS",
              desc: "Record customer payments with optional manual TDS deduction.",
            },
            {
              href: "/app/settings/pdf",
              title: "Invoice PDF Template",
              desc: "Customize brand color, logo, bank details, and UPI QR code.",
            },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="block">
              <Card className="h-full transition-colors hover:border-neutral-400">
                <CardHeader>
                  <CardTitle className="text-sm">{item.title}</CardTitle>
                  <CardDescription className="text-xs">{item.desc}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-medium tracking-wide text-neutral-500 uppercase">
          Purchases &amp; Procure-to-Pay (Active)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              href: "/app/purchases/orders",
              title: "Purchase Orders",
              desc: "Issue vendor POs with live Input GST previews.",
            },
            {
              href: "/app/purchases/bills",
              title: "Purchase Bills",
              desc: "GRN weighted-average stock-in, Input GST & bill-time TDS.",
            },
            {
              href: "/app/purchases/debit-notes",
              title: "Debit Notes",
              desc: "Vendor adjustments and tracked goods returns.",
            },
            {
              href: "/app/purchases/payments",
              title: "Payments Made",
              desc: "Settle AP with the TDS double-deduction guard.",
            },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="block">
              <Card className="h-full transition-colors hover:border-neutral-400">
                <CardHeader>
                  <CardTitle className="text-sm">{item.title}</CardTitle>
                  <CardDescription className="text-xs">{item.desc}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-medium tracking-wide text-neutral-500 uppercase">
          Accounting &amp; Reports (Active)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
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
              href: "/app/reports/parties",
              title: "Party Ledger & Aging",
              desc: "AR/AP aging buckets and chronological party statements.",
            },
            {
              href: "/app/reports/gst",
              title: "GST & TDS Registers",
              desc: "GSTR-1/3B data export CSVs, HSN summary & TDS totals.",
            },
            {
              href: "/app/reports/stock",
              title: "Stock Summary & Ledger",
              desc: "Weighted-average valuation & append-only movements.",
            },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="block">
              <Card className="h-full transition-colors hover:border-neutral-400">
                <CardHeader>
                  <CardTitle className="text-sm">{item.title}</CardTitle>
                  <CardDescription className="text-xs">{item.desc}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
