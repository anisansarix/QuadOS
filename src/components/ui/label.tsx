import * as React from "react";

import { cn } from "@/lib/utils";

const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      className={cn("text-xs leading-none font-semibold tracking-wide text-[#33414C]", className)}
      {...props}
    />
  ),
);
Label.displayName = "Label";

export { Label };
