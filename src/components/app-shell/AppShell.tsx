"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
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
  Paintbrush,
  Percent,
  Plus,
  ReceiptIndianRupee,
  Scale,
  ShieldCheck,
  ShoppingBag,
  UserSquare2,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { QuadOSLogo } from "@/components/brand/QuadOSLogo";
import { useTheme } from "@/components/theme/ThemeProvider";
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
  user: { name: string; email: string; emailVerified?: boolean };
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

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  show: boolean;
}

const RAIL_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-rail-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--q-rail)]";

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
  const { theme } = useTheme();
  const isLightRail = theme.railMode !== "dark";
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeDrawerRef = useRef<HTMLButtonElement>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const dailyItems: NavItem[] = [
    {
      href: "/app/sales/invoices",
      label: "Tax Invoices",
      icon: FileSpreadsheet,
      show: canReadSales,
    },
    {
      href: "/app/sales/receipts",
      label: "Receipts & TDS",
      icon: ReceiptIndianRupee,
      show: canReadSales,
    },
    {
      href: "/app/purchases/bills",
      label: "Purchase Bills",
      icon: FileSpreadsheet,
      show: canReadPurchases,
    },
    {
      href: "/app/purchases/payments",
      label: "Payments Made",
      icon: ReceiptIndianRupee,
      show: canReadPurchases,
    },
    { href: "/app/masters/parties", label: "Parties", icon: UserSquare2, show: canReadParties },
    { href: "/app/masters/items", label: "Items & Services", icon: Package, show: canReadItems },
  ].filter((item) => item.show);

  const commercialItems: NavItem[] = [
    { href: "/app/sales/quotations", label: "Quotations", icon: FileText, show: canReadSales },
    { href: "/app/sales/orders", label: "Sales Orders", icon: ShoppingBag, show: canReadSales },
    {
      href: "/app/sales/credit-notes",
      label: "Credit Notes",
      icon: FileMinus2,
      show: canReadSales,
    },
    {
      href: "/app/purchases/orders",
      label: "Purchase Orders",
      icon: ShoppingBag,
      show: canReadPurchases,
    },
    {
      href: "/app/purchases/debit-notes",
      label: "Debit Notes",
      icon: FileMinus2,
      show: canReadPurchases,
    },
  ].filter((item) => item.show);

  const accountingReportItems: NavItem[] = [
    { href: "/app/reports", label: "Reports Hub", icon: BarChart3, show: canReadReports },
    {
      href: "/app/reports/trial-balance",
      label: "Trial Balance",
      icon: Scale,
      show: canReadReports,
    },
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
      href: "/app/reports/parties",
      label: "Party Aging",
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
      label: "Stock Summary",
      icon: Package,
      show: canReadReports && hasInventoryModule,
    },
    {
      href: "/app/accounting/opening-balances",
      label: "Opening Balances",
      icon: Landmark,
      show: canReadAccounting,
    },
    {
      href: "/app/accounting/journals",
      label: "Manual Journals",
      icon: FileText,
      show: canReadAccounting,
    },
    {
      href: "/app/masters/gl-accounts",
      label: "Chart of Accounts",
      icon: BookOpen,
      show: canReadAccounting,
    },
    { href: "/app/masters/tax-rates", label: "Tax Rates", icon: Percent, show: canReadAccounting },
  ].filter((item) => item.show);

  const settingsItems: NavItem[] = [
    { href: "/app/settings/company", label: "Company Settings", icon: Building2, show: true },
    { href: "/app/settings/branches", label: "Branches & GSTINs", icon: GitBranch, show: true },
    {
      href: "/app/settings/warehouses",
      label: "Warehouses",
      icon: Warehouse,
      show: hasInventoryModule,
    },
    {
      href: "/app/settings/theme",
      label: "Appearance & Theme",
      icon: Paintbrush,
      show: true,
    },
    {
      href: "/app/settings/pdf",
      label: "Invoice PDF Template",
      icon: Palette,
      show: canReadCompany,
    },
    { href: "/app/settings/members", label: "Team & Roles", icon: Users, show: canReadMembers },
    { href: "/app/settings/security", label: "Security & 2FA", icon: ShieldCheck, show: true },
    {
      href: "/app/settings/audit-logs",
      label: "Audit Log",
      icon: ClipboardList,
      show: canReadAudit,
    },
  ].filter((item) => item.show);

  const commercialActive = commercialItems.some((item) => pathname.startsWith(item.href));
  const reportsActive = accountingReportItems.some((item) =>
    item.href === "/app/reports" ? pathname === item.href : pathname.startsWith(item.href),
  );
  const settingsActive = settingsItems.some((item) => pathname.startsWith(item.href));

  const [commercialOpen, setCommercialOpen] = useState(commercialActive);
  const [reportsOpen, setReportsOpen] = useState(reportsActive);
  const [settingsOpen, setSettingsOpen] = useState(settingsActive);

  useEffect(() => {
    if (!drawerOpen) return;
    closeDrawerRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        menuButtonRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen]);

  function closeDrawer() {
    setDrawerOpen(false);
    menuButtonRef.current?.focus();
  }

  async function handleSwitchOrg(organizationId: string) {
    if (!organizationId || organizationId === activeOrganizationId) return;
    setSwitching(true);
    setSwitchError(null);
    try {
      const response = await fetch("/api/v1/platform/organizations/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId }),
      });
      if (!response.ok) {
        setSwitchError("Could not switch organization. Please retry.");
        return;
      }
      router.refresh();
    } catch {
      setSwitchError("Network error while switching organization.");
    } finally {
      setSwitching(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await authClient.signOut();
      router.push("/sign-in");
      router.refresh();
    } catch {
      setSignOutError("Unable to sign out right now. Try again.");
      setSigningOut(false);
    }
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
        aria-current={active ? "page" : undefined}
        onClick={() => setDrawerOpen(false)}
        className={cn(
          "flex items-center gap-2.5 rounded-[var(--q-radius)] px-2.5 py-2.5 text-[13px] font-medium transition-colors duration-150 md:py-1.5",
          RAIL_FOCUS,
          active
            ? "bg-[var(--q-accent)] text-[var(--q-accent-ink)]"
            : "text-[var(--q-rail-muted)] hover:bg-[var(--q-rail-hover)] hover:text-[var(--q-rail-ink)]",
        )}
      >
        <Icon className="h-4 w-4 shrink-0 opacity-90" aria-hidden="true" />
        <span className="truncate">{item.label}</span>
      </Link>
    );
  }

  function renderCollapsibleSection(
    title: string,
    items: NavItem[],
    isOpen: boolean,
    toggle: () => void,
  ) {
    if (items.length === 0) return null;
    return (
      <div className="flex flex-col gap-0.5">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          className={cn(
            "flex items-center justify-between rounded-md px-2.5 py-1.5 text-[10px] font-semibold tracking-[0.09em] text-[var(--q-rail-subtle)] uppercase transition-colors hover:bg-[var(--q-rail-hover)] hover:text-[var(--q-rail-ink)] md:py-1",
            RAIL_FOCUS,
          )}
        >
          <span>{title}</span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform duration-150",
              isOpen ? "rotate-0" : "-rotate-90",
            )}
            aria-hidden="true"
          />
        </button>
        {isOpen ? (
          <div className="flex flex-col gap-0.5 pt-0.5">{items.map(renderNavLink)}</div>
        ) : null}
      </div>
    );
  }

  function renderSidebarContent(isMobile: boolean) {
    return (
      <div className="flex h-full flex-col gap-3.5 bg-[var(--q-rail)] p-4 text-[var(--q-rail-ink)]">
        <div className="flex items-center justify-between border-b border-[var(--q-rail-box-border)] pb-3">
          <Link
            href="/app"
            onClick={() => setDrawerOpen(false)}
            className={cn("flex items-center rounded-md py-0.5", RAIL_FOCUS)}
          >
            <QuadOSLogo tone={isLightRail ? "dark" : "light"} size="md" />
          </Link>
          {isMobile ? (
            <button
              ref={closeDrawerRef}
              type="button"
              className={cn(
                "rounded-[var(--q-radius)] p-1.5 text-[var(--q-rail-muted)] hover:bg-[var(--q-rail-hover)] hover:text-[var(--q-rail-ink)]",
                RAIL_FOCUS,
              )}
              onClick={closeDrawer}
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="space-y-2 rounded-[var(--q-radius)] border border-[var(--q-rail-box-border)] bg-[var(--q-rail-box-bg)] p-2.5">
          <label
            htmlFor={isMobile ? "org-switcher-mobile" : "org-switcher"}
            className="block text-[10px] font-semibold tracking-[0.08em] text-[var(--q-rail-subtle)] uppercase"
          >
            Organization
          </label>
          <select
            id={isMobile ? "org-switcher-mobile" : "org-switcher"}
            aria-label="Switch organization"
            value={activeOrganizationId}
            disabled={switching}
            onChange={(e) => handleSwitchOrg(e.target.value)}
            className={cn(
              "h-8 w-full rounded-[var(--q-radius)] border border-[var(--q-rail-box-border)] bg-[var(--q-rail-input-bg)] px-2 text-xs font-medium text-[var(--q-rail-ink)] disabled:opacity-60",
              RAIL_FOCUS,
            )}
          >
            {organizations.map((org) => (
              <option
                key={org.organizationId}
                value={org.organizationId}
                className="bg-[var(--q-rail)] text-[var(--q-rail-ink)]"
              >
                {org.name}
              </option>
            ))}
          </select>
          <div className="sr-only" aria-live="polite">
            {switching ? "Switching organization…" : ""}
          </div>
          {switchError ? (
            <p role="alert" className="text-[11px] text-[var(--q-rail-danger)]">
              {switchError}
            </p>
          ) : null}
          <div className="flex items-center justify-between pt-0.5">
            <Link
              href="/onboarding"
              className={cn(
                "inline-flex items-center gap-1 rounded px-0.5 text-[11px] font-medium text-[var(--q-rail-muted)] hover:text-[var(--q-rail-ink)] hover:underline",
                RAIL_FOCUS,
              )}
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              New org
            </Link>
            {primaryStateCode ? (
              <span className="font-mono text-[10px] text-[var(--q-rail-subtle)]">
                {primaryStateCode}
              </span>
            ) : null}
          </div>
        </div>

        <nav
          aria-label="Workspace navigation"
          className="flex flex-1 flex-col gap-3.5 overflow-y-auto pr-0.5"
        >
          <div className="flex flex-col gap-0.5">
            {renderNavLink({ href: "/app", label: "Overview", icon: LayoutDashboard })}
          </div>

          {dailyItems.length > 0 ? (
            <div className="flex flex-col gap-0.5">
              <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.09em] text-[var(--q-rail-subtle)] uppercase">
                Daily Operations
              </p>
              {dailyItems.map(renderNavLink)}
            </div>
          ) : null}

          {renderCollapsibleSection("Orders & Notes", commercialItems, commercialOpen, () =>
            setCommercialOpen((v) => !v),
          )}

          {renderCollapsibleSection(
            "Accounting & Reports",
            accountingReportItems,
            reportsOpen,
            () => setReportsOpen((v) => !v),
          )}

          {renderCollapsibleSection("Setup & Admin", settingsItems, settingsOpen, () =>
            setSettingsOpen((v) => !v),
          )}
        </nav>

        <div className="space-y-2.5 border-t border-[var(--q-rail-box-border)] pt-3">
          <div className="space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-medium text-[var(--q-rail-ink)]">{user.name}</p>
              <span className="shrink-0 rounded-[3px] border border-[var(--q-rail-box-border)] bg-[var(--q-rail-box-bg)] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--q-rail-muted)]">
                {roleName}
              </span>
            </div>
            <p className="truncate text-xs text-[var(--q-rail-subtle)]">{user.email}</p>
          </div>
          {signOutError ? (
            <p role="alert" className="text-[11px] text-[var(--q-rail-danger)]">
              {signOutError}
            </p>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={signingOut}
            className={cn(
              "w-full border-[var(--q-rail-box-border)] bg-[var(--q-rail-box-bg)] text-[var(--q-rail-ink)] hover:bg-[var(--q-rail-hover)]",
              RAIL_FOCUS,
            )}
            onClick={handleSignOut}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {signingOut ? "Signing out…" : "Sign Out"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[var(--q-canvas)]">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-[var(--q-radius)] bg-[var(--q-rail)] px-4 py-2 text-sm font-semibold text-[var(--q-rail-ink)] focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:ring-2 focus:ring-[var(--q-accent)] focus:outline-none"
      >
        Skip to main content
      </a>

      <aside className="hidden w-64 shrink-0 border-r border-[var(--q-rail-edge)] bg-[var(--q-rail)] md:sticky md:top-0 md:block md:h-screen">
        {renderSidebarContent(false)}
      </aside>

      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation"
        >
          <div className="fixed inset-0 bg-[#0F1519]/50" onClick={closeDrawer} aria-hidden="true" />
          <aside className="relative z-10 h-full w-64 border-r border-[var(--q-rail-edge)] bg-[var(--q-rail)]">
            {renderSidebarContent(true)}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-[var(--q-rail-edge)] bg-[var(--q-rail)] px-4 text-[var(--q-rail-ink)] md:hidden">
          <button
            ref={menuButtonRef}
            type="button"
            className={cn(
              "rounded-[var(--q-radius)] p-2 text-[var(--q-rail-muted)] hover:bg-[var(--q-rail-hover)] hover:text-[var(--q-rail-ink)]",
              RAIL_FOCUS,
            )}
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link
            href="/app"
            className={cn("flex items-center rounded-[var(--q-radius)]", RAIL_FOCUS)}
          >
            <QuadOSLogo tone={isLightRail ? "dark" : "light"} size="sm" />
          </Link>
          {canReadSales ? (
            <Link
              href="/app/sales/invoices"
              aria-label="Go to tax invoices"
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-[var(--q-radius)] bg-[var(--q-accent)] text-[var(--q-accent-ink)] hover:bg-[var(--q-accent-hover)]",
                RAIL_FOCUS,
              )}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : (
            <div className="w-9" />
          )}
        </header>

        <div className="border-b border-[var(--q-border)] bg-[var(--q-surface-muted)] px-4 py-2 sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[var(--q-radius)] border border-[#B6D3CE] bg-[#DFECEA] px-2 py-0.5 font-semibold text-[#12443E]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1B6B63]" aria-hidden="true" />
                {fyLabel ? fyLabel : "April–March FY"}
              </span>
              {primaryGstin ? (
                <span className="rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--q-ink)]">
                  {primaryGstin}
                </span>
              ) : null}
              <span className="rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface)] px-2 py-0.5 font-medium text-[var(--q-ink-muted)]">
                {hasInventoryModule ? "Inventory Active" : "Services Mode"}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-1.5 sm:flex">
                {canReadSales && pathname !== "/app" ? (
                  <Link
                    href="/app/sales/invoices"
                    className="inline-flex items-center gap-1 rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--q-ink)] transition-colors hover:border-[var(--q-accent)] hover:text-[var(--q-accent)]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Invoice
                  </Link>
                ) : null}
                {canReadPurchases && pathname !== "/app" ? (
                  <Link
                    href="/app/purchases/bills"
                    className="inline-flex items-center gap-1 rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--q-ink)] transition-colors hover:border-[var(--q-accent)] hover:text-[var(--q-accent)]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Bill
                  </Link>
                ) : null}
              </div>
              <span className="hidden font-mono text-[11px] text-[var(--q-ink-subtle)] lg:inline">
                INR · IST
              </span>
            </div>
          </div>
        </div>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8"
        >
          {user.emailVerified === false ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface-muted)] px-3 py-2 text-xs text-[var(--q-ink-muted)]">
              <span>Your email address ({user.email}) is not yet verified.</span>
              <Link
                href="/app/settings/security"
                className="font-semibold text-[var(--q-accent)] hover:underline"
              >
                Verify in Security &amp; 2FA
              </Link>
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
