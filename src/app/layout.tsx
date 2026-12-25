import type { Metadata } from "next";
import { Inter_Tight, JetBrains_Mono, Source_Sans_3 } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";

import "@/app/globals.css";
import { ThemeProvider } from "@/components/theme/ThemeProvider";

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

const themeInitScript = `
(function(){
  try {
    var raw = localStorage.getItem('quados.theme.v1');
    if (!raw) return;
    var cfg = JSON.parse(raw);
    var p = {
      'civic-ledger': ['#F6F3EC','#FCFBF8','#EFEAE0','#D6CEBE','#E3DCD0','#182026','#4A555C','#5F6A72','#182026','#0F1519'],
      'zinc-neutral': ['#F4F4F5','#FFFFFF','#ECECEE','#D4D4D8','#E4E4E7','#18181B','#52525B','#71717A','#18181B','#09090B'],
      'petrol-clearing': ['#F3F7F5','#FFFFFF','#E7EFEC','#C9D7D2','#DCE6E2','#0F1F1B','#3E544D','#5B6F68','#0E3B30','#08271F'],
      'royal-indigo': ['#F8FAFC','#FFFFFF','#EFF3F8','#CBD5E1','#E2E8F0','#0F172A','#475569','#64748B','#0F172A','#020617'],
      'amber-parchment': ['#FAF6F0','#FFFDF9','#F2EAE0','#DDD0BF','#EAE0D2','#221A14','#57483B','#746254','#241B15','#140E0A'],
      'cobalt-blueprint': ['#F2F6FA','#FFFFFF','#E6EEF6','#C6D3E1','#DCE6F0','#10233A','#43566C','#5D7086','#10233A','#081422']
    }[cfg.preset];
    if (!p) return;
    var r = document.documentElement.style;
    r.setProperty('--q-canvas', p[0]); r.setProperty('--q-surface', p[1]);
    r.setProperty('--q-surface-muted', p[2]); r.setProperty('--q-border', p[3]);
    r.setProperty('--q-border-subtle', p[4]); r.setProperty('--q-ink', p[5]);
    r.setProperty('--q-ink-muted', p[6]); r.setProperty('--q-ink-subtle', p[7]);
    if (cfg.railMode === 'light') {
      r.setProperty('--q-rail', p[1]); r.setProperty('--q-rail-edge', p[3]);
      r.setProperty('--q-rail-ink', p[5]); r.setProperty('--q-rail-muted', p[6]);
      r.setProperty('--q-rail-subtle', p[7]); r.setProperty('--q-rail-danger', '#9B2626');
    } else if (cfg.railMode === 'muted') {
      r.setProperty('--q-rail', p[2]); r.setProperty('--q-rail-edge', p[3]);
      r.setProperty('--q-rail-ink', p[5]); r.setProperty('--q-rail-muted', p[6]);
      r.setProperty('--q-rail-subtle', p[7]); r.setProperty('--q-rail-danger', '#9B2626');
    } else {
      r.setProperty('--q-rail', p[8]); r.setProperty('--q-rail-edge', p[9]);
      r.setProperty('--q-rail-danger', '#F5B7B1');
    }
    if (/^#[0-9a-fA-F]{6}$/.test(cfg.accentHex || '')) {
      r.setProperty('--q-accent', cfg.accentHex);
    }
  } catch (e) {}
})();
`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang="en"
      className={`${interTight.variable} ${sourceSans.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          id="quados-theme-init"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: themeInitScript }}
        />
      </head>
      <body className="min-h-screen bg-[var(--q-canvas)] text-[var(--q-ink)] antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
