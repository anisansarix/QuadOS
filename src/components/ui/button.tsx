import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--q-radius)] text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--q-canvas)] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "border border-[var(--q-accent-hover)] bg-[var(--q-accent)] text-[var(--q-accent-ink)] hover:bg-[var(--q-accent-hover)]",
        destructive: "border border-[#9B2626] bg-[#B42D2D] text-[#FCFBF8] hover:bg-[#9B2626]",
        outline:
          "border border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)] hover:bg-[var(--q-surface-muted)]",
        secondary:
          "border border-[var(--q-border)] bg-[var(--q-surface-muted)] text-[var(--q-ink)] hover:bg-[var(--q-border-subtle)]",
        ghost:
          "text-[var(--q-ink-muted)] hover:bg-[var(--q-surface-muted)] hover:text-[var(--q-ink)]",
        link: "text-[var(--q-accent)] underline-offset-4 hover:text-[var(--q-accent-hover)] hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-[var(--q-radius)] px-3 text-xs",
        lg: "h-10 rounded-[var(--q-radius)] px-6 text-[15px]",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
