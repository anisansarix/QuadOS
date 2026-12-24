import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-[var(--q-radius)] border px-2 py-0.5 text-[11px] font-semibold tracking-wide transition-colors",
  {
    variants: {
      variant: {
        default: "border-[var(--q-ink)] bg-[var(--q-ink)] text-[var(--q-surface)]",
        secondary:
          "border-[var(--q-border)] bg-[var(--q-surface-muted)] text-[var(--q-ink)]",
        success: "border-[#B6D3CE] bg-[#DFECEA] text-[#12443E]",
        warning: "border-[#E2CB92] bg-[#F6ECD4] text-[#6E480E]",
        destructive: "border-[#E8BCBC] bg-[#FAE6E6] text-[#9B2626]",
        outline: "border-[var(--q-border)] bg-transparent text-[var(--q-ink-muted)]",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
