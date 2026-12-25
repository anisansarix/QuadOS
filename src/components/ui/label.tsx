import * as React from "react";

import { cn } from "@/lib/utils";

const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      className={cn(
        "text-xs leading-none font-semibold tracking-wide text-[var(--q-ink-muted)]",
        className,
      )}
      {...props}
    />
  ),
);
Label.displayName = "Label";

export { Label };
