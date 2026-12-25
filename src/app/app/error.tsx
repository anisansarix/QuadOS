"use client";

import Link from "next/link";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
      <Alert variant="destructive" className="w-full text-left">
        <h1 className="font-[family-name:var(--q-font-display)] text-lg font-semibold text-[var(--q-ink)]">
          Unable to load workspace screen
        </h1>
        <p className="mt-1 text-sm text-[var(--q-ink-muted)]">
          A temporary error prevented this screen from rendering. No posted records were modified.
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
          <Link href="/app">Back to Overview</Link>
        </Button>
      </div>
    </div>
  );
}
