import type { Metadata } from "next";
import { Inter_Tight, JetBrains_Mono, Source_Sans_3 } from "next/font/google";
import type { ReactNode } from "react";

import "@/app/globals.css";

const interTight = Inter_Tight({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-inter-tight",
  display: "swap",
});

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-source-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "QuadOS — India-First Modular ERP",
  description:
    "Audit-safe modular ERP for Indian B2B Trading & Wholesale and Services & Agencies. Cloud SaaS or self-hosted Docker.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${interTight.variable} ${sourceSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-[#F6F3EC] text-[#182026] antialiased">{children}</body>
    </html>
  );
}
