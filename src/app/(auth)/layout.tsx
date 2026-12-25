import Link from "next/link";
import type { ReactNode } from "react";
import { Check } from "lucide-react";

import { QuadOSLogo } from "@/components/brand/QuadOSLogo";

const highlights = [
  "Multi-GSTIN branches and April–March FY series",
  "Exact decimal INR accounting (NUMERIC(18,4))",
  "Immutable Credit/Debit Note reversal trails",
  "Cloud SaaS or self-hosted Docker parity",
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-[var(--q-canvas)] lg:grid-cols-[440px_1fr]">
      <aside className="hidden flex-col justify-between border-r border-[var(--q-rail-edge)] bg-[#182026] p-10 text-[#E8E3D9] lg:flex">
        <div>
          <Link href="/" className="inline-flex items-center">
            <QuadOSLogo tone="light" size="lg" />
          </Link>

          <div className="mt-14 space-y-4">
            <h1 className="font-[family-name:var(--q-font-display)] text-3xl leading-tight font-semibold tracking-tight text-[#FCFBF8]">
              Audit-safe operations for Indian B2B finance teams.
            </h1>
            <p className="text-sm leading-relaxed text-[#CBD2D7]">
              Built as one modular monolith for distributors, wholesalers, and service agencies
              across India.
            </p>
          </div>

          <ul className="mt-10 space-y-3 border-t border-white/10 pt-8 text-sm text-[#CBD2D7]">
            {highlights.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#88C5BD]" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="font-mono text-[11px] text-[#9BA5AC]">
          INR (en-IN) · IST Asia/Kolkata · PG16 RLS
        </p>
      </aside>

      <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-8">
        <Link href="/" className="mb-8 inline-flex items-center lg:hidden">
          <QuadOSLogo tone="dark" size="lg" />
        </Link>
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}
