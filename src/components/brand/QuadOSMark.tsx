import { cn } from "@/lib/utils";

export interface QuadOSMarkProps {
  className?: string;
  size?: "sm" | "md" | "lg";
}

const sizeMap = {
  sm: "h-6 w-6",
  md: "h-7 w-7",
  lg: "h-9 w-9",
};

/**
 * Geometric 4-quadrant ledger mark representing QuadOS core modules:
 * Sales, Purchases, Inventory, and Accounting.
 */
export function QuadOSMark({ className, size = "md" }: QuadOSMarkProps) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn(sizeMap[size], "shrink-0", className)}
    >
      <rect width="28" height="28" rx="6" fill="#182026" />
      <rect x="5" y="5" width="8" height="8" rx="1.5" fill="#B44C2A" />
      <rect x="15" y="5" width="8" height="8" rx="1.5" fill="#FCFBF8" fillOpacity="0.92" />
      <rect x="5" y="15" width="8" height="8" rx="1.5" fill="#FCFBF8" fillOpacity="0.92" />
      <rect x="15" y="15" width="8" height="8" rx="1.5" fill="#1B6B63" />
    </svg>
  );
}
