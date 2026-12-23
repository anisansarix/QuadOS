"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  ClipboardList,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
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
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switching, setSwitching] = useState(false);

  const navItems = [
    { href: "/app", label: "Overview", icon: LayoutDashboard, show: true },
    { href: "/app/settings/company", label: "Company Settings", icon: Building2, show: true },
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

      <nav aria-label="Workspace navigation" className="flex flex-1 flex-col gap-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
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
        })}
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
