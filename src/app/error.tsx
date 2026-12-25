"use client";

import Link from "next/link";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
      <Alert variant="destructive" className="w-full text-left">
        <h1 className="font-[family-name:var(--q-font-display)] text-lg font-semibold text-[var(--q-ink)]">
          Something went wrong
        </h1>
        <p className="mt-1 text-sm text-[var(--q-ink-muted)]">
          An unexpected error occurred while loading this page. Your financial data remains safe.
        </p>
        {error.digest ? (
          <p className="mt-2 font-mono text-xs text-[var(--q-ink-subtle)]">
            Reference ID: {error.digest}
          </p>
        ) : null}
      </Alert>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button type="button" onClick={reset}>
          Try Again
        </Button>
        <Button asChild variant="outline">
          <Link href="/app">Go to Dashboard</Link>
        </Button>
      </div>
    </main>
  );
}
