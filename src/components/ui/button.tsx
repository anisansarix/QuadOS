import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B44C2A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F3EC] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "border border-[#9A3E20] bg-[#B44C2A] text-[#FCFBF8] hover:bg-[#9A3E20]",
        destructive: "border border-[#9B2626] bg-[#B42D2D] text-[#FCFBF8] hover:bg-[#9B2626]",
        outline:
          "border border-[#CFC6B4] bg-[#FCFBF8] text-[#182026] hover:border-[#B5AA96] hover:bg-[#EFEAE0]",
        secondary:
          "border border-[#D6CEBE] bg-[#EFEAE0] text-[#182026] hover:border-[#C2B8A5] hover:bg-[#E3DCD0]",
        ghost: "text-[#33414C] hover:bg-[#EFEAE0] hover:text-[#182026]",
        link: "text-[#B44C2A] underline-offset-4 hover:text-[#8F381B] hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-10 rounded-md px-6 text-[15px]",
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
