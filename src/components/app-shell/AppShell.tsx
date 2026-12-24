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

import { QuadOSMark } from "@/components/brand/QuadOSMark";
import { Button } from "@/components/ui/button";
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
  fyLabel?: string;
  primaryGstin?: string | null;
  primaryStateCode?: string | null;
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
  fyLabel,
  primaryGstin,
  primaryStateCode,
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
      label: "Receipts & TDS",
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
          "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150",
          active
            ? "bg-[#B44C2A] text-[#FCFBF8]"
            : "text-[#CBD2D7] hover:bg-white/[0.07] hover:text-[#FCFBF8]",
        )}
      >
        <Icon className="h-4 w-4 shrink-0 opacity-90" aria-hidden="true" />
        <span className="truncate">{item.label}</span>
      </Link>
    );
  }

  function renderNavSection(
    title: string,
    items: Array<{ href: string; label: string; icon: typeof LayoutDashboard }>,
  ) {
    if (items.length === 0) return null;
    return (
      <div className="flex flex-col gap-0.5">
        <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.09em] text-[#7E8A93] uppercase">
          {title}
        </p>
        {items.map(renderNavLink)}
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col gap-4 bg-[#182026] p-4 text-[#E8E3D9]">
      <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
        <Link href="/app" className="flex items-center gap-2.5">
          <QuadOSMark size="sm" />
          <span className="font-[family-name:var(--font-inter-tight)] text-lg font-semibold tracking-tight text-[#FCFBF8]">
            QuadOS
          </span>
        </Link>
        <button
          type="button"
          className="rounded-md p-1 text-[#CBD2D7] hover:bg-white/10 md:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-2 rounded-md border border-white/10 bg-white/[0.04] p-2.5">
        <label
          htmlFor="org-switcher"
          className="block text-[10px] font-semibold tracking-[0.08em] text-[#9BA5AC] uppercase"
        >
          Organization
        </label>
        <select
          id="org-switcher"
          aria-label="Switch organization"
          value={activeOrganizationId}
          disabled={switching}
          onChange={(e) => handleSwitchOrg(e.target.value)}
          className="h-8 w-full rounded border border-white/15 bg-[#0F1519] px-2 text-xs font-medium text-[#FCFBF8] focus-visible:ring-2 focus-visible:ring-[#B44C2A] focus-visible:outline-none disabled:opacity-60"
        >
          {organizations.map((org) => (
            <option key={org.organizationId} value={org.organizationId} className="bg-[#182026]">
              {org.name}
            </option>
          ))}
        </select>
        <div className="flex items-center justify-between pt-0.5">
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#CBD2D7] hover:text-[#FCFBF8] hover:underline"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            New org
          </Link>
          {primaryStateCode ? (
            <span className="font-mono text-[10px] text-[#9BA5AC]">{primaryStateCode}</span>
          ) : null}
        </div>
      </div>

      <nav
        aria-label="Workspace navigation"
        className="flex flex-1 flex-col gap-4 overflow-y-auto pr-0.5"
      >
        <div className="flex flex-col gap-0.5">
          {renderNavLink({ href: "/app", label: "Overview", icon: LayoutDashboard })}
        </div>
        {renderNavSection("Order-to-Cash", salesItems)}
        {renderNavSection("Procure-to-Pay", purchasesItems)}
        {renderNavSection("Accounting", accountingItems)}
        {renderNavSection("Reports", reportItems)}
        {renderNavSection("Masters", mastersItems)}
        {renderNavSection("Settings", settingsItems)}
      </nav>

      <div className="space-y-3 border-t border-white/10 pt-3.5">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium text-[#FCFBF8]">{user.name}</p>
            <span className="shrink-0 rounded-[3px] border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#CBD2D7]">
              {roleName}
            </span>
          </div>
          <p className="truncate text-xs text-[#9BA5AC]">{user.email}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="w-full border-white/15 bg-white/[0.04] text-[#FCFBF8] hover:border-white/25 hover:bg-white/10"
          onClick={handleSignOut}
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F3EC]">
      <aside className="hidden w-64 shrink-0 border-r border-[#0F1519] bg-[#182026] md:sticky md:top-0 md:block md:h-screen">
        {sidebarContent}
      </aside>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-[#0F1519]/50"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-64 border-r border-[#0F1519] bg-[#182026]">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-[#0F1519] bg-[#182026] px-4 text-[#FCFBF8] md:hidden">
          <button
            type="button"
            className="rounded-md p-1.5 text-[#CBD2D7] hover:bg-white/10"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link href="/app" className="flex items-center gap-2">
            <QuadOSMark size="sm" />
            <span className="font-[family-name:var(--font-inter-tight)] text-base font-semibold">
              QuadOS
            </span>
          </Link>
          <div className="w-8" />
        </header>

        <div className="border-b border-[#D6CEBE] bg-[#EFEAE0] px-4 py-2 sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#B6D3CE] bg-[#DFECEA] px-2 py-0.5 font-semibold text-[#12443E]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1B6B63]" aria-hidden="true" />
                {fyLabel ? `FY ${fyLabel}` : "April–March FY"}
              </span>
              {primaryGstin ? (
                <span className="rounded-[4px] border border-[#C8CFD4] bg-[#E3E6E8] px-2 py-0.5 font-mono text-[11px] font-medium text-[#182026]">
                  {primaryGstin}
                </span>
              ) : null}
              <span
                className={cn(
                  "rounded-[4px] border px-2 py-0.5 font-semibold",
                  hasInventoryModule
                    ? "border-[#E4BDAE] bg-[#F5E3DC] text-[#8F381B]"
                    : "border-[#D6CEBE] bg-[#FCFBF8] text-[#4A555C]",
                )}
              >
                {hasInventoryModule ? "Inventory Active" : "Services Mode"}
              </span>
            </div>
            <span className="font-mono text-[11px] text-[#5F6A72]">
              INR (en-IN) · IST Asia/Kolkata
            </span>
          </div>
        </div>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
