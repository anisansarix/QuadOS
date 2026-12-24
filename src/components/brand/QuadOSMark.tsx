import { useId } from "react";

import { cn } from "@/lib/utils";

export interface QuadOSMarkProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  variant?: "tile" | "mono-light" | "mono-dark";
}

const sizeMap = {
  sm: "h-6 w-6",
  md: "h-7 w-7",
  lg: "h-9 w-9",
};

/**
 * QuadOS signature infinity-OS brand mark derived from the official
 * QuadOS wordmark (continuous O -> S ribbon).
 */
export function QuadOSMark({ className, size = "md", variant = "tile" }: QuadOSMarkProps) {
  const reactId = useId();
  const gradId = `quados-os-${reactId.replace(/:/g, "")}`;

  if (variant === "tile") {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={cn(sizeMap[size], "shrink-0", className)}
      >
        <defs>
          <linearGradient id={gradId} x1="6" y1="10" x2="26" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FCFBF8" />
            <stop offset="68%" stopColor="#E3DCD0" />
            <stop offset="100%" stopColor="#9BA5AC" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="7" fill="#182026" />
        <path
          d="M14.8 19.3C13.7 20.6 12.1 21.4 10.3 21.4C7.3 21.4 5 19.0 5 16C5 13.0 7.3 10.6 10.3 10.6C13.1 10.6 14.8 12.7 16.4 15.1L18.4 18.1C19.6 19.9 20.8 21.4 23.0 21.4C25.2 21.4 27 19.9 27 18.0C27 16.1 25.3 15.1 22.9 14.4C20.9 13.8 19.6 13.1 19.6 11.9C19.6 10.8 20.8 10.0 22.6 10.0C24.2 10.0 25.5 10.6 26.2 11.5"
          stroke={`url(#${gradId})`}
          strokeWidth="2.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const stroke = variant === "mono-light" ? "#FCFBF8" : "#182026";
  const tail = variant === "mono-light" ? "#9BA5AC" : "#4A555C";

  return (
    <svg
      viewBox="0 0 40 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn(
        size === "sm" ? "h-4 w-auto" : size === "lg" ? "h-7 w-auto" : "h-5 w-auto",
        "shrink-0",
        className,
      )}
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="6" x2="36" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={stroke} />
          <stop offset="65%" stopColor={stroke} />
          <stop offset="100%" stopColor={tail} />
        </linearGradient>
      </defs>
      <path
        d="M16.2 16.8C14.7 18.8 12.6 19.8 10.2 19.8C6.1 19.8 3.2 16.5 3.2 12.2C3.2 7.8 6.1 4.5 10.2 4.5C14.1 4.5 16.2 7.5 18.6 11.1L21.3 15.1C23.0 17.6 24.8 19.8 28.1 19.8C31.5 19.8 34.4 17.9 34.4 15.2C34.4 12.5 32.0 11.2 28.6 10.2C25.9 9.4 24.1 8.5 24.1 6.7C24.1 5.1 25.8 4.0 28.4 4.0C30.7 4.0 32.6 4.8 33.7 6.1"
        stroke={`url(#${gradId})`}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
