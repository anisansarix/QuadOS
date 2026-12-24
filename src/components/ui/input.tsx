import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn(
        "flex h-9 w-full rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface)] px-3 py-1.5 text-sm text-[var(--q-ink)] placeholder:text-[var(--q-ink-subtle)] focus-visible:border-[var(--q-accent)] focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[var(--q-surface-muted)] disabled:opacity-70",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export { Input };
