import Link from "next/link";
import type { ReactNode } from "react";
import { Check } from "lucide-react";

import { QuadOSMark } from "@/components/brand/QuadOSMark";

const highlights = [
  "Multi-GSTIN branches and April–March FY series",
  "Exact decimal INR accounting (NUMERIC(18,4))",
  "Immutable Credit/Debit Note reversal trails",
  "Cloud SaaS or self-hosted Docker parity",
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-[#F6F3EC] lg:grid-cols-[440px_1fr]">
      <aside className="hidden flex-col justify-between border-r border-[#0F1519] bg-[#182026] p-10 text-[#E8E3D9] lg:flex">
        <div>
          <Link href="/" className="flex items-center gap-2.5">
            <QuadOSMark size="md" />
            <span className="font-[family-name:var(--font-inter-tight)] text-xl font-semibold tracking-tight text-[#FCFBF8]">
              QuadOS
            </span>
          </Link>

          <div className="mt-14 space-y-4">
            <h1 className="font-[family-name:var(--font-inter-tight)] text-3xl leading-tight font-semibold tracking-tight text-[#FCFBF8]">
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
        <Link href="/" className="mb-8 flex items-center gap-2.5 lg:hidden">
          <QuadOSMark size="md" />
          <span className="font-[family-name:var(--font-inter-tight)] text-xl font-semibold tracking-tight text-[#182026]">
            QuadOS
          </span>
        </Link>
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}
