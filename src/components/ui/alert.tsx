import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const alertVariants = cva("relative w-full rounded-[var(--q-radius)] border px-4 py-3 text-sm", {
  variants: {
    variant: {
      default: "border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)]",
      destructive: "border-[#E8BCBC] bg-[#FAE6E6] text-[#9B2626]",
      success: "border-[#B6D3CE] bg-[#DFECEA] text-[#12443E]",
      warning: "border-[#E2CB92] bg-[#F6ECD4] text-[#6E480E]",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}

function Alert({ className, variant, ...props }: AlertProps) {
  return <div role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

export { Alert };
