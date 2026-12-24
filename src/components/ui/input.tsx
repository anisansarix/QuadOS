import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn(
        "flex h-9 w-full rounded-md border border-[#CFC6B4] bg-[#FCFBF8] px-3 py-1.5 text-sm text-[#182026] placeholder:text-[#7E8A93] focus-visible:border-[#B44C2A] focus-visible:ring-2 focus-visible:ring-[#B44C2A]/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#EFEAE0] disabled:opacity-70",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export { Input };
