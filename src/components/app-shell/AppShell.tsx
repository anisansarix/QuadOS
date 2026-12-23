"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  FileMinus2,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Palette,
  Percent,
  Plus,
  ReceiptIndianRupee,
  Scale,
  ShoppingBag,
  UserSquare2,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { authClient } from "@/server/auth/client";

export interface AppShellOrg {
  organizationId: string;
  name: string;
  slug: string;
  roleSlug: string;
  roleName: string;
}

export interface AppShellProps {
  children: ReactNode;
  user: { name: string; email: string };
  roleName: string;
  activeOrganizationId: string;
  organizations: AppShellOrg[];
  hasInventoryModule: boolean;
  canReadMembers: boolean;
  canReadAudit: boolean;
  canReadParties: boolean;
  canReadItems: boolean;
  canReadAccounting: boolean;
  canReadSales: boolean;
  canReadPurchases: boolean;
  canReadReports: boolean;
  canReadCompany: boolean;
}

export function AppShell({
  children,
  user,
  roleName,
  activeOrganizationId,
  organizations,
  hasInventoryModule,
  canReadMembers,
  canReadAudit,
  canReadParties,
  canReadItems,
  canReadAccounting,
  canReadSales,
  canReadPurchases,
  canReadReports,
  canReadCompany,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switching, setSwitching] = useState(false);

  const mastersItems = [
    { href: "/app/masters/parties", label: "Parties", icon: UserSquare2, show: canReadParties },
    { href: "/app/masters/items", label: "Items & Services", icon: Package, show: canReadItems },
    { href: "/app/masters/tax-rates", label: "Tax Rates", icon: Percent, show: canReadAccounting },
    {
      href: "/app/masters/gl-accounts",
      label: "Chart of Accounts",
      icon: BookOpen,
      show: canReadAccounting,
    },
  ].filter((item) => item.show);

  const salesItems = [
    { href: "/app/sales/quotations", label: "Quotations", icon: FileText, show: canReadSales },
    { href: "/app/sales/orders", label: "Sales Orders", icon: ShoppingBag, show: canReadSales },
    {
      href: "/app/sales/invoices",
      label: "Tax Invoices",
      icon: FileSpreadsheet,
      show: canReadSales,
    },
    {
      href: "/app/sales/credit-notes",
      label: "Credit Notes",
      icon: FileMinus2,
      show: canReadSales,
    },
    {
      href: "/app/sales/receipts",
      label: "Receipts",
      icon: ReceiptIndianRupee,
      show: canReadSales,
    },
  ].filter((item) => item.show);

  const purchasesItems = [
    {
      href: "/app/purchases/orders",
      label: "Purchase Orders",
      icon: ShoppingBag,
      show: canReadPurchases,
    },
    {
      href: "/app/purchases/bills",
      label: "Purchase Bills",
      icon: FileSpreadsheet,
      show: canReadPurchases,
    },
    {
      href: "/app/purchases/debit-notes",
      label: "Debit Notes",
      icon: FileMinus2,
      show: canReadPurchases,
    },
    {
      href: "/app/purchases/payments",
      label: "Payments Made",
      icon: ReceiptIndianRupee,
      show: canReadPurchases,
    },
  ].filter((item) => item.show);

  const accountingItems = [
    {
      href: "/app/accounting/opening-balances",
      label: "Opening Balances",
      icon: Landmark,
      show: canReadAccounting,
    },
  ].filter((item) => item.show);

  const reportItems = [
    { href: "/app/reports", label: "Reports Hub", icon: BarChart3, show: canReadReports },
    {
      href: "/app/reports/profit-and-loss",
      label: "Profit & Loss",
      icon: BarChart3,
      show: canReadReports,
    },
    {
      href: "/app/reports/balance-sheet",
      label: "Balance Sheet",
      icon: Landmark,
      show: canReadReports,
    },
    {
      href: "/app/reports/trial-balance",
      label: "Trial Balance",
      icon: Scale,
      show: canReadReports,
    },
    {
      href: "/app/reports/parties",
      label: "Party Ledger & Aging",
      icon: Users,
      show: canReadReports,
    },
    {
      href: "/app/reports/gst",
      label: "GST & TDS Registers",
      icon: FileSpreadsheet,
      show: canReadReports,
    },
    {
      href: "/app/reports/stock",
      label: "Stock Summary & Ledger",
      icon: Package,
      show: canReadReports && hasInventoryModule,
    },
  ].filter((item) => item.show);

  const settingsItems = [
    { href: "/app/settings/company", label: "Company Settings", icon: Building2, show: true },
    {
      href: "/app/settings/pdf",
      label: "Invoice PDF Template",
      icon: Palette,
      show: canReadCompany,
    },
    { href: "/app/settings/branches", label: "Branches & GSTINs", icon: GitBranch, show: true },
    {
      href: "/app/settings/warehouses",
      label: "Warehouses",
      icon: Warehouse,
      show: hasInventoryModule,
    },
    { href: "/app/settings/members", label: "Team & Roles", icon: Users, show: canReadMembers },
    {
      href: "/app/settings/audit-logs",
      label: "Audit Log",
      icon: ClipboardList,
      show: canReadAudit,
    },
  ].filter((item) => item.show);

  async function handleSwitchOrg(organizationId: string) {
    if (!organizationId || organizationId === activeOrganizationId) return;
    setSwitching(true);
    try {
      const response = await fetch("/api/v1/platform/organizations/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId }),
      });
      if (response.ok) {
        router.refresh();
      }
    } finally {
      setSwitching(false);
    }
  }

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  }

  function renderNavLink(item: { href: string; label: string; icon: typeof LayoutDashboard }) {
    const Icon = item.icon;
    const active =
      item.href === "/app" || item.href === "/app/reports"
        ? pathname === item.href
        : pathname.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setDrawerOpen(false)}
        className={cn(
          "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
          active
            ? "bg-neutral-900 text-neutral-50"
            : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950",
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {item.label}
      </Link>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <Link href="/app" className="text-lg font-semibold tracking-tight text-neutral-950">
          QuadOS
        </Link>
        <button
          type="button"
          className="rounded-md p-1 text-neutral-600 hover:bg-neutral-100 md:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="org-switcher"
          className="text-xs font-medium tracking-wide text-neutral-500 uppercase"
        >
          Organization
        </label>
        <Select
          id="org-switcher"
          aria-label="Switch organization"
          value={activeOrganizationId}
          disabled={switching}
          onChange={(e) => handleSwitchOrg(e.target.value)}
        >
          {organizations.map((org) => (
            <option key={org.organizationId} value={org.organizationId}>
              {org.name}
            </option>
          ))}
        </Select>
        <Link
          href="/onboarding"
          className="inline-flex items-center gap-1 text-xs text-neutral-600 hover:text-neutral-950 hover:underline"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New organization
        </Link>
      </div>

      <Separator />

      <nav aria-label="Workspace navigation" className="flex flex-1 flex-col gap-4 overflow-y-auto">
        <div className="flex flex-col gap-1">
          {renderNavLink({ href: "/app", label: "Overview", icon: LayoutDashboard })}
        </div>

        {salesItems.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="px-3 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
              Sales
            </p>
            {salesItems.map(renderNavLink)}
          </div>
        ) : null}

        {purchasesItems.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="px-3 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
              Purchases
            </p>
            {purchasesItems.map(renderNavLink)}
          </div>
        ) : null}

        {accountingItems.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="px-3 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
              Accounting
            </p>
            {accountingItems.map(renderNavLink)}
          </div>
        ) : null}

        {reportItems.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="px-3 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
              Reports
            </p>
            {reportItems.map(renderNavLink)}
          </div>
        ) : null}

        {mastersItems.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="px-3 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
              Masters
            </p>
            {mastersItems.map(renderNavLink)}
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <p className="px-3 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
            Settings
          </p>
          {settingsItems.map(renderNavLink)}
        </div>
      </nav>

      <Separator />

      <div className="space-y-3">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium text-neutral-950">{user.name}</p>
            <Badge variant="outline">{roleName}</Badge>
          </div>
          <p className="truncate text-xs text-neutral-500">{user.email}</p>
        </div>
        <Button variant="outline" size="sm" className="w-full" onClick={handleSignOut}>
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-neutral-50">
      <aside className="hidden w-64 shrink-0 border-r border-neutral-200 bg-white md:block">
        {sidebarContent}
      </aside>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-neutral-950/30"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-64 border-r border-neutral-200 bg-white shadow-lg">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-neutral-200 bg-white px-4 md:hidden">
          <button
            type="button"
            className="rounded-md p-1.5 text-neutral-700 hover:bg-neutral-100"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link href="/app" className="text-base font-semibold text-neutral-950">
            QuadOS
          </Link>
          <div className="w-8" />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
