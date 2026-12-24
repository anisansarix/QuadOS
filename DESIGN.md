# QuadOS Design System — Civic Ledger

## World & Intent

QuadOS uses **Civic Ledger**, an institutional-modernist visual system inspired by mid-century Indian civic architecture (Chandigarh / IIM Ahmedabad): exposed structural proportions, warm sandstone paper, a deep slate-charcoal navigation rail, brick-terracotta primary actions, and steel-teal balanced/verified indicators.

It replaces generic cool-gray SaaS styling with an unmistakable, high-legibility operational identity across the landing page (`/`), auth flows (`/sign-in`, `/sign-up`), application shell (`AppShell`), overview (`/app`), and all ERP registers.

## Color Palette & Tokens

Tokens are declared in [globals.css](src/app/globals.css) via Tailwind v4 `@theme inline`.

### Surfaces & Structural Neutrals

| Role | Token | Hex | Usage |
| :--- | :--- | :--- | :--- |
| Workspace Canvas | `--color-sandstone-100` | `#F6F3EC` | Page background across `/`, auth, and `/app/*`. |
| Raised Paper Surface | `--color-sandstone-50` | `#FCFBF8` | Cards, tables, inputs, and form panels. |
| Muted Band / Header | `--color-sandstone-200` | `#EFEAE0` | Reconciliation strip, table headers, footer, secondary buttons. |
| Subtle Divider | `--color-sandstone-300` | `#E3DCD0` | Inner table row dividers and card header borders. |
| Structural Hairline | `--color-sandstone-400` | `#D6CEBE` | Primary 1px borders, section rules, and card outlines. |
| Deep Slate Rail | `--color-slate-900` | `#182026` | App sidebar rail, auth identity panel, dark deployment band. |
| Rail Edge | `--color-slate-950` | `#0F1519` | Sidebar borders and dark-surface inputs. |

### Ink & Contrast

| Role | Hex | Usage |
| :--- | :--- | :--- |
| Primary Ink | `#182026` | Headings, table figures, active labels. |
| Secondary Ink | `#4A555C` | Descriptions, metadata, helper copy. |
| Subtle Ink | `#5F6A72` | Table headers, uppercase labels, timestamps. |
| On-Dark Primary | `#FCFBF8` | Text inside the slate rail and dark bands. |
| On-Dark Muted | `#CBD2D7` | Inactive rail links and secondary dark-band copy. |

### Brand & Semantic Accents

| Role | Surface / Border | Ink / Fill | Usage |
| :--- | :--- | :--- | :--- |
| Brick Terracotta (Primary) | `#9A3E20` border | `#B44C2A` fill | Primary buttons, active sidebar nav item, focus rings. |
| Steel Teal (Verified / Balanced) | `#DFECEA` / `#B6D3CE` | `#12443E` / `#1B6B63` | `POSTED` status, balanced `Dr = Cr`, active FY badge. |
| Ochre (Partial / Advisory) | `#F6ECD4` / `#E2CB92` | `#6E480E` / `#7C5312` | `PARTIAL` settlements, warnings, pending actions. |
| Crimson (Destructive / Void) | `#FAE6E6` / `#E8BCBC` | `#9B2626` / `#B42D2D` | Errors, `VOID` / cancelled states, destructive actions. |

## Typography

Loaded via `next/font/google` in [layout.tsx](src/app/layout.tsx) (self-hosted at build time for CSP compatibility):

- **Display / Headings (`--font-inter-tight`):** `Inter Tight` (500, 600, 700). Tight negative tracking (`-0.02em` to `-0.03em`) on page titles and KPI totals.
- **UI Body (`--font-source-sans`):** `Source Sans 3` (400, 500, 600, 700). Readable prose, navigation, and form labels.
- **Data / Statutory Codes (`--font-jetbrains-mono`):** `JetBrains Mono` (400, 500, 600). Reserved strictly for tabular INR figures, GSTINs, PANs, HSN/SAC codes, and sequential document numbers (`MH/26-27/0126`).
- **`font-variant-numeric: tabular-nums`** is enabled globally on `body` and `Table` so INR columns align precisely.

## Elevation, Borders & Radius

- **Declare elevation once:** Cards and panels use a single crisp `1px solid #D6CEBE` border on `#FCFBF8` with no competing wide drop shadows.
- **Radius scale:** Cards `rounded-lg` (8px), inputs/buttons/nav `rounded-md` (6px), status badges `rounded-[4px]` (4px).
- **Fixed-width status cells:** Status badges inside registers (`POSTED`, `PARTIAL`, `DRAFT`) use uniform width and uppercase tracked micro-labels (`10–11px`) for rapid vertical scanning.

## Signature Component: GST & Ledger Reconciliation Strip

Rendered at the top of the `/app/*` workspace in [AppShell.tsx](src/components/app-shell/AppShell.tsx) on `#EFEAE0` with a `1px solid #D6CEBE` bottom rule:
- Active Indian Financial Year badge (April–March, steel-teal)
- Default Branch GSTIN tag (monospace slate chip)
- Company mode flag (`Inventory Active` vs `Services Mode`)
- Locale & timezone stamp (`INR (en-IN) · IST Asia/Kolkata`)

## Brand Mark & Wordmark

- **Reference asset:** [quados-wordmark-reference.jpg](public/brand/quados-wordmark-reference.jpg) — official geometric `Quad` wordmark paired with a continuous infinity-`OS` ribbon loop.
- **Full lockup:** [QuadOSLogo.tsx](src/components/brand/QuadOSLogo.tsx) renders `Quad` in `Inter Tight` Semibold joined to the vector infinity-`OS` stroke in `light` (on `#182026` dark slate) and `dark` (on `#F6F3EC` warm sandstone).
- **Compact icon / favicon:** [QuadOSMark.tsx](src/components/brand/QuadOSMark.tsx) and [icon.svg](src/app/icon.svg) render the continuous infinity-`OS` ribbon mark inside a rounded `#182026` tile (with `mono-light` and `mono-dark` variants).

## Do / Don't

- **Do** use exact `en-IN` INR formatting and `tabular-nums` on every financial figure.
- **Do** use hairline-divided summary bands (`divide-x`) instead of nesting cards inside cards.
- **Do** label illustrative data honestly as synthetic demo data.
- **Don't** introduce gradients, glassmorphism blobs, or purple/indigo SaaS defaults.
- **Don't** use monospace font as decoration on prose headings or marketing copy.
