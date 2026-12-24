import Link from "next/link";
import { ArrowRight, Check, Container, Cloud, Lock, Scale, Layers } from "lucide-react";

import { QuadOSMark } from "@/components/brand/QuadOSMark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const demoInvoices = [
  {
    no: "MH/26-27/0126",
    party: "Kaveri Bearings LLP",
    supply: "27-MH · CGST+SGST",
    status: "POSTED",
    variant: "success" as const,
    total: "4,82,620.00",
  },
  {
    no: "MH/26-27/0125",
    party: "Deccan Precision Tools",
    supply: "29-KA · IGST",
    status: "PARTIAL",
    variant: "warning" as const,
    total: "2,14,000.00",
  },
  {
    no: "MH/26-27/0124",
    party: "Narmada Logistics",
    supply: "24-GJ · IGST",
    status: "POSTED",
    variant: "success" as const,
    total: "1,59,300.00",
  },
  {
    no: "MH/26-27/0123",
    party: "Surya Switchgear Co.",
    supply: "27-MH · CGST+SGST",
    status: "DRAFT",
    variant: "secondary" as const,
    total: "88,500.00",
  },
];

const capabilities = [
  {
    area: "Order-to-Cash",
    summary:
      "Quotations, Sales Orders, immutable sequential GST Tax Invoices, Credit Notes with optional warehouse restocking, and Receipts with manual TDS deductions.",
    tag: "O2C",
  },
  {
    area: "Procure-to-Pay",
    summary:
      "Purchase Orders, Goods Receipts and Purchase Bills with AS-2 moving weighted-average costing, Input GST capture, Debit Notes, and TDS-guarded AP payments.",
    tag: "P2P",
  },
  {
    area: "Toggleable Inventory",
    summary:
      "Append-only stock ledger scoped by warehouse. Trading firms track live valuation; service agencies disable inventory cleanly inside the same codebase.",
    tag: "INV",
  },
  {
    area: "Double-Entry Accounting",
    summary:
      "Every posted document writes a balanced journal entry in exact decimal precision. Trial Balance, GL Ledger, Party Aging, P&L, and FY-aware Balance Sheet included.",
    tag: "GL",
  },
  {
    area: "India GST & Exports",
    summary:
      "Multi-GSTIN branches, April–March FY numbering, effective-dated HSN/SAC tax splits, GSTR-1/3B CSV exports, NIC E-Invoice v1.1 JSON, and E-Way Bill ₹50k advisory.",
    tag: "GST",
  },
  {
    area: "PDFs & Async Dispatch",
    summary:
      "Server-side Tax Invoice, Credit Note, Quotation, and Purchase Order PDFs with branding and UPI QR, archived and emailed via pg-boss background jobs.",
    tag: "PDF",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#F6F3EC] text-[#182026]">
      <header className="sticky top-0 z-20 border-b border-[#D6CEBE] bg-[#F6F3EC]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <QuadOSMark size="md" />
            <span className="font-[family-name:var(--font-inter-tight)] text-xl font-semibold tracking-tight text-[#182026]">
              QuadOS
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-7 text-sm md:flex">
            <a href="#capabilities" className="font-medium text-[#4A555C] hover:text-[#182026]">
              Modules
            </a>
            <a href="#deployment" className="font-medium text-[#4A555C] hover:text-[#182026]">
              Deployment
            </a>
            <a href="#integrity" className="font-medium text-[#4A555C] hover:text-[#182026]">
              Architecture
            </a>
            <Link href="/api/health" className="font-medium text-[#4A555C] hover:text-[#182026]">
              Status
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Button asChild variant="ghost" size="sm">
              <Link href="/sign-in">Sign In</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/sign-up">
                Create Workspace
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        <section className="border-b border-[#D6CEBE]">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.92fr_1.28fr] lg:items-center lg:gap-12 lg:px-8 lg:py-24">
            <div className="space-y-6">
              <h1 className="font-[family-name:var(--font-inter-tight)] text-4xl leading-[1.06] font-semibold tracking-[-0.03em] text-[#182026] sm:text-5xl">
                Audit-safe ERP built for Indian B2B trading and services.
              </h1>
              <p className="max-w-lg text-base leading-relaxed text-[#4A555C] sm:text-[17px]">
                One modular monolith codebase that runs identically as cloud multi-tenant SaaS or
                self-hosted Docker. Exact INR decimal math, immutable posted ledgers, and
                multi-GSTIN branches without vendor lock-in.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button asChild size="lg">
                  <Link href="/sign-up">
                    Create Workspace
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg">
                  <Link href="/app">Open App</Link>
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-[#D6CEBE] pt-6 text-xs">
                <div>
                  <p className="font-mono text-sm font-semibold text-[#182026]">NUMERIC(18,4)</p>
                  <p className="mt-0.5 text-[#5F6A72]">Exact decimal INR</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-[#182026]">FORCE RLS</p>
                  <p className="mt-0.5 text-[#5F6A72]">Tenant isolation</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-semibold text-[#182026]">Apr–Mar FY</p>
                  <p className="mt-0.5 text-[#5F6A72]">Multi-GSTIN series</p>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-[#C9C0AF] bg-[#FCFBF8]">
              <div className="flex items-center justify-between border-b border-[#0F1519] bg-[#182026] px-4 py-2.5 text-xs text-[#E8E3D9]">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#B44C2A]" aria-hidden="true" />
                  <span className="font-medium text-[#FCFBF8]">Mehta Industrial Trading</span>
                  <span className="hidden font-mono text-[11px] text-[#9BA5AC] sm:inline">
                    27AABCM1429B1Z5
                  </span>
                </div>
                <span className="rounded-[3px] border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-[#CBD2D7]">
                  FY 2026–27
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6CEBE] bg-[#EFEAE0] px-4 py-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-[3px] border border-[#B6D3CE] bg-[#DFECEA] px-1.5 py-0.5 font-semibold text-[#12443E]">
                    <Check className="h-3 w-3" aria-hidden="true" />
                    Dr = Cr Balanced
                  </span>
                  <span className="rounded-[3px] border border-[#E4BDAE] bg-[#F5E3DC] px-1.5 py-0.5 font-semibold text-[#8F381B]">
                    Inventory Active
                  </span>
                </div>
                <span className="font-mono text-[10px] text-[#5F6A72]">Synthetic Demo Data</span>
              </div>

              <div className="grid grid-cols-3 divide-x divide-[#E3DCD0] border-b border-[#D6CEBE] bg-[#FCFBF8]">
                <div className="p-2.5 sm:p-3.5">
                  <p className="text-[10px] font-semibold tracking-wider text-[#5F6A72] uppercase">
                    Receivables
                  </p>
                  <p className="mt-1 font-[family-name:var(--font-inter-tight)] text-[15px] font-semibold whitespace-nowrap text-[#182026] sm:text-xl">
                    ₹18,42,650
                  </p>
                </div>
                <div className="p-2.5 sm:p-3.5">
                  <p className="text-[10px] font-semibold tracking-wider text-[#5F6A72] uppercase">
                    Net GST
                  </p>
                  <p className="mt-1 font-[family-name:var(--font-inter-tight)] text-[15px] font-semibold whitespace-nowrap text-[#182026] sm:text-xl">
                    ₹3,24,180
                  </p>
                </div>
                <div className="p-2.5 sm:p-3.5">
                  <p className="text-[10px] font-semibold tracking-wider text-[#5F6A72] uppercase">
                    Stock Value
                  </p>
                  <p className="mt-1 font-[family-name:var(--font-inter-tight)] text-[15px] font-semibold whitespace-nowrap text-[#182026] sm:text-xl">
                    ₹29,60,125
                  </p>
                </div>
              </div>

              <div>
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-[#D6CEBE] bg-[#F3EFE6] text-[10px] font-semibold tracking-wider text-[#5F6A72] uppercase">
                    <tr>
                      <th className="px-3.5 py-2">Invoice</th>
                      <th className="hidden px-2.5 py-2 sm:table-cell">Customer</th>
                      <th className="hidden px-2.5 py-2 md:table-cell">Supply</th>
                      <th className="px-2.5 py-2">Status</th>
                      <th className="px-3.5 py-2 text-right">INR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D8]">
                    {demoInvoices.map((inv) => (
                      <tr key={inv.no} className="hover:bg-[#F6F3EC]/70">
                        <td className="px-3.5 py-3">
                          <span className="block font-mono text-[11px] font-medium whitespace-nowrap text-[#182026]">
                            {inv.no}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-[#5F6A72] sm:hidden">
                            {inv.party}
                          </span>
                        </td>
                        <td className="hidden px-2.5 py-3 whitespace-nowrap text-[#1F282E] sm:table-cell">
                          {inv.party}
                        </td>
                        <td className="hidden px-2.5 py-3 font-mono text-[10.5px] whitespace-nowrap text-[#5F6A72] md:table-cell">
                          {inv.supply}
                        </td>
                        <td className="px-2.5 py-3">
                          <Badge
                            variant={inv.variant}
                            className="w-[62px] justify-center px-0 py-0 text-[10px]"
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono text-[11.5px] font-medium whitespace-nowrap text-[#182026]">
                          {inv.total}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        <section id="capabilities" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-2xl space-y-2 pb-8">
            <h2 className="font-[family-name:var(--font-inter-tight)] text-2xl font-semibold tracking-tight text-[#182026] sm:text-3xl">
              Complete operational core for trading and service firms
            </h2>
            <p className="text-sm text-[#4A555C] sm:text-base">
              Built on one unified Goods (HSN) and Services (SAC) catalog. Enable warehouse and
              stock-ledger workflows for distributors; turn them off cleanly for agencies.
            </p>
          </div>

          <div className="divide-y divide-[#D6CEBE] border-y border-[#D6CEBE]">
            {capabilities.map((cap) => (
              <div
                key={cap.tag}
                className="grid gap-3 py-5 sm:grid-cols-[88px_220px_1fr] sm:items-baseline sm:gap-6"
              >
                <span className="inline-flex w-12 items-center justify-center rounded-[3px] border border-[#D6CEBE] bg-[#EFEAE0] py-0.5 font-mono text-[11px] font-semibold text-[#33414C]">
                  {cap.tag}
                </span>
                <h3 className="font-[family-name:var(--font-inter-tight)] text-lg font-semibold text-[#182026]">
                  {cap.area}
                </h3>
                <p className="text-sm leading-relaxed text-[#4A555C]">{cap.summary}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="deployment" className="border-y border-[#0F1519] bg-[#182026] text-[#E8E3D9]">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-2 pb-10">
              <h2 className="font-[family-name:var(--font-inter-tight)] text-2xl font-semibold tracking-tight text-[#FCFBF8] sm:text-3xl">
                One codebase. Two deployment models.
              </h2>
              <p className="text-sm text-[#CBD2D7] sm:text-base">
                Same Next.js modular monolith, same PostgreSQL 16 schema, same migrations. Swap
                storage and email providers by environment configuration alone.
              </p>
            </div>

            <div className="grid gap-px overflow-hidden rounded-lg border border-white/15 bg-white/15 md:grid-cols-2">
              <div className="space-y-4 bg-[#182026] p-6 sm:p-8">
                <div className="flex items-center gap-2.5 text-[#FCFBF8]">
                  <Cloud className="h-5 w-5 text-[#E4BDAE]" aria-hidden="true" />
                  <h3 className="font-[family-name:var(--font-inter-tight)] text-xl font-semibold">
                    Cloud Multi-Tenant SaaS
                  </h3>
                </div>
                <p className="text-sm leading-relaxed text-[#CBD2D7]">
                  Shared-database tenancy guarded by application-level RBAC and PostgreSQL FORCE ROW
                  LEVEL SECURITY on every organization record.
                </p>
                <ul className="space-y-2 pt-1 text-xs text-[#CBD2D7]">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#88C5BD]" aria-hidden="true" />
                    Managed PostgreSQL 16+ with pg-boss async worker
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#88C5BD]" aria-hidden="true" />
                    S3 / Cloudflare R2 PDF archive provider
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#88C5BD]" aria-hidden="true" />
                    Resend or SMTP transactional dispatch
                  </li>
                </ul>
              </div>

              <div className="space-y-4 bg-[#1E272E] p-6 sm:p-8">
                <div className="flex items-center gap-2.5 text-[#FCFBF8]">
                  <Container className="h-5 w-5 text-[#88C5BD]" aria-hidden="true" />
                  <h3 className="font-[family-name:var(--font-inter-tight)] text-xl font-semibold">
                    Self-Hosted Docker
                  </h3>
                </div>
                <p className="text-sm leading-relaxed text-[#CBD2D7]">
                  Run on your own VPS or office server with a minimal 2-container footprint. Zero
                  Redis required, zero proprietary lock-in.
                </p>
                <ul className="space-y-2 pt-1 text-xs text-[#CBD2D7]">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#88C5BD]" aria-hidden="true" />
                    app + postgres:16+ via docker compose
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#88C5BD]" aria-hidden="true" />
                    Local volume or S3-compatible MinIO storage
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[#88C5BD]" aria-hidden="true" />
                    Encrypted backup &amp; restore drill scripts included
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section id="integrity" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid gap-8 md:grid-cols-3">
            <div className="space-y-2">
              <Scale className="h-5 w-5 text-[#B44C2A]" aria-hidden="true" />
              <h3 className="font-[family-name:var(--font-inter-tight)] text-lg font-semibold text-[#182026]">
                Immutable posted records
              </h3>
              <p className="text-sm leading-relaxed text-[#4A555C]">
                Posted invoices, bills, stock ledger rows, and journal entries cannot be overwritten
                or deleted. Adjustments always post explicit Credit Notes, Debit Notes, or
                reversals.
              </p>
            </div>
            <div className="space-y-2">
              <Lock className="h-5 w-5 text-[#1B6B63]" aria-hidden="true" />
              <h3 className="font-[family-name:var(--font-inter-tight)] text-lg font-semibold text-[#182026]">
                Tenant isolation at DB layer
              </h3>
              <p className="text-sm leading-relaxed text-[#4A555C]">
                Every query runs inside the tenant context backed by Better Auth sessions,
                server-side RBAC checks, and PostgreSQL NOBYPASSRLS row-level security policies.
              </p>
            </div>
            <div className="space-y-2">
              <Layers className="h-5 w-5 text-[#33414C]" aria-hidden="true" />
              <h3 className="font-[family-name:var(--font-inter-tight)] text-lg font-semibold text-[#182026]">
                India-first as data
              </h3>
              <p className="text-sm leading-relaxed text-[#4A555C]">
                Organization → Company (PAN) → Branch (GSTIN) → Warehouse. State codes,
                effective-dated tax slabs, and April–March FY numbering stay configurable rather
                than hardcoded.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#D6CEBE] bg-[#EFEAE0]">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-xs text-[#4A555C] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <QuadOSMark size="sm" />
            <span className="font-semibold text-[#182026]">QuadOS</span>
            <span>·</span>
            <span>Pre-launch software; CA &amp; legal review required for statutory claims.</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/sign-in" className="hover:text-[#182026] hover:underline">
              Sign In
            </Link>
            <Link href="/sign-up" className="hover:text-[#182026] hover:underline">
              Create Workspace
            </Link>
            <Link href="/api/health" className="hover:text-[#182026] hover:underline">
              Health
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
