import { useId } from "react";

import { cn } from "@/lib/utils";

export interface QuadOSLogoProps {
  tone?: "dark" | "light";
  size?: "sm" | "md" | "lg";
  className?: string;
}

const heightMap = {
  sm: "h-5",
  md: "h-6",
  lg: "h-8",
};

/**
 * Full QuadOS wordmark lockup combining geometric "Quad" lettering
 * with the continuous infinity-OS ribbon mark.
 */
export function QuadOSLogo({ tone = "dark", size = "md", className }: QuadOSLogoProps) {
  const reactId = useId();
  const gradId = `quados-lockup-${reactId.replace(/:/g, "")}`;
  const ink = tone === "light" ? "#FCFBF8" : "#182026";
  const tail = tone === "light" ? "#9BA5AC" : "#5F6A72";

  return (
    <svg
      viewBox="0 0 104 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="QuadOS"
      className={cn(heightMap[size], "w-auto shrink-0", className)}
    >
      <defs>
        <linearGradient id={gradId} x1="60" y1="8" x2="98" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={ink} />
          <stop offset="62%" stopColor={ink} />
          <stop offset="100%" stopColor={tail} />
        </linearGradient>
      </defs>

      <text
        x="0"
        y="24"
        fill={ink}
        fontFamily="var(--font-inter-tight), 'Inter Tight', system-ui, sans-serif"
        fontSize="26"
        fontWeight="600"
        letterSpacing="-0.03em"
      >
        Quad
      </text>

      <g transform="translate(-8.5, 0.2)">
        <path
          d="M84.4 20.6C82.9 22.8 80.5 24.1 77.7 24.1C73.2 24.1 69.9 20.6 69.9 16.0C69.9 11.4 73.2 7.9 77.7 7.9C81.9 7.9 84.3 11.0 86.9 14.9L89.7 19.1C91.5 21.8 93.6 24.1 97.4 24.1C101.2 24.1 104.5 22.0 104.5 19.1C104.5 16.1 101.8 14.7 98.0 13.7C95.0 12.9 93.0 11.9 93.0 10.0C93.0 8.3 94.9 7.2 97.8 7.2C100.3 7.2 102.4 8.1 103.6 9.6"
          stroke={`url(#${gradId})`}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
