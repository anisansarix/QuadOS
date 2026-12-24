import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold tracking-wide transition-colors",
  {
    variants: {
      variant: {
        default: "border-[#0F1519] bg-[#182026] text-[#FCFBF8]",
        secondary: "border-[#D6CEBE] bg-[#EFEAE0] text-[#33414C]",
        success: "border-[#B6D3CE] bg-[#DFECEA] text-[#12443E]",
        warning: "border-[#E2CB92] bg-[#F6ECD4] text-[#6E480E]",
        destructive: "border-[#E8BCBC] bg-[#FAE6E6] text-[#9B2626]",
        outline: "border-[#CFC6B4] bg-transparent text-[#4A555C]",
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
