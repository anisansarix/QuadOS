import type { Metadata } from "next";
import type { ReactNode } from "react";

import "@/app/globals.css";

export const metadata: Metadata = {
  title: "QuadOS — India-First Modular ERP",
  description: "Single modular monolith ERP for Indian B2B Trading and Services SMBs.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-50 text-neutral-950 antialiased">{children}</body>
    </html>
  );
}
