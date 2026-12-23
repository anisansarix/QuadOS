import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-start justify-center gap-6 px-6 py-16">
      <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-medium text-neutral-700">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
        Phase 2.1 Foundation Active
      </div>
      <h1 className="text-4xl font-semibold tracking-tight text-neutral-950">QuadOS</h1>
      <p className="max-w-xl text-base text-neutral-600">
        India-first, modular ERP web application for B2B Trading &amp; Wholesale and Services &amp;
        Agencies. Built as a Postgres-portable modular monolith.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/api/health">Check Health Endpoint</Link>
        </Button>
      </div>
    </main>
  );
}
