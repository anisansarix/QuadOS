import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-start justify-center gap-6 px-6 py-16">
      <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-medium text-neutral-700">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
        India-First Modular ERP
      </div>
      <h1 className="text-4xl font-semibold tracking-tight text-neutral-950">QuadOS</h1>
      <p className="max-w-xl text-base text-neutral-600">
        Production-grade, Postgres-portable ERP for Indian B2B Trading &amp; Wholesale and Services
        &amp; Agencies. Multi-GSTIN branches, exact INR accounting, and immutable audit trails.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/sign-up">
            Create Workspace
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/sign-in">Sign In</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/app">Open App</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href="/api/health">Health</Link>
        </Button>
      </div>
    </main>
  );
}
