export type ThemePresetId =
  | "civic-ledger"
  | "zinc-neutral"
  | "petrol-clearing"
  | "royal-indigo"
  | "amber-parchment"
  | "cobalt-blueprint";

export type ThemeRadius = "none" | "sm" | "md" | "lg" | "xl";
export type ThemeDensity = "compact" | "comfortable" | "spacious";
export type ThemeRailMode = "dark" | "light" | "muted";
export type ThemeFontMode = "civic" | "clean" | "mono-data";

export interface ThemeConfig {
  preset: ThemePresetId;
  accentHex: string;
  radius: ThemeRadius;
  density: ThemeDensity;
  railMode: ThemeRailMode;
  fontMode: ThemeFontMode;
}

export interface ThemePresetDefinition {
  id: ThemePresetId;
  name: string;
  description: string;
  canvas: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  borderSubtle: string;
  ink: string;
  inkMuted: string;
  inkSubtle: string;
  railDark: string;
  railDarkEdge: string;
  defaultAccent: string;
}

export const THEME_STORAGE_KEY = "quados.theme.v1";

export const THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: "civic-ledger",
    name: "Civic Ledger",
    description: "Warm sandstone, slate rail, and brick terracotta.",
    canvas: "#F6F3EC",
    surface: "#FCFBF8",
    surfaceMuted: "#EFEAE0",
    border: "#D6CEBE",
    borderSubtle: "#E3DCD0",
    ink: "#182026",
    inkMuted: "#4A555C",
    inkSubtle: "#5F6A72",
    railDark: "#182026",
    railDarkEdge: "#0F1519",
    defaultAccent: "#B44C2A",
  },
  {
    id: "zinc-neutral",
    name: "Zinc Neutral",
    description: "Minimal crisp zinc surfaces and high-contrast ink.",
    canvas: "#F4F4F5",
    surface: "#FFFFFF",
    surfaceMuted: "#ECECEE",
    border: "#D4D4D8",
    borderSubtle: "#E4E4E7",
    ink: "#18181B",
    inkMuted: "#52525B",
    inkSubtle: "#71717A",
    railDark: "#18181B",
    railDarkEdge: "#09090B",
    defaultAccent: "#18181B",
  },
  {
    id: "petrol-clearing",
    name: "Petrol Clearing",
    description: "Cool alabaster sheets paired with deep petrol green.",
    canvas: "#F3F7F5",
    surface: "#FFFFFF",
    surfaceMuted: "#E7EFEC",
    border: "#C9D7D2",
    borderSubtle: "#DCE6E2",
    ink: "#0F1F1B",
    inkMuted: "#3E544D",
    inkSubtle: "#5B6F68",
    railDark: "#0E3B30",
    railDarkEdge: "#08271F",
    defaultAccent: "#0E4D3E",
  },
  {
    id: "royal-indigo",
    name: "Royal Indigo",
    description: "Modern cool slate with crisp indigo primary actions.",
    canvas: "#F8FAFC",
    surface: "#FFFFFF",
    surfaceMuted: "#EFF3F8",
    border: "#CBD5E1",
    borderSubtle: "#E2E8F0",
    ink: "#0F172A",
    inkMuted: "#475569",
    inkSubtle: "#64748B",
    railDark: "#0F172A",
    railDarkEdge: "#020617",
    defaultAccent: "#4F46E5",
  },
  {
    id: "amber-parchment",
    name: "Amber Parchment",
    description: "Warm ivory paper, espresso rail, and ochre accents.",
    canvas: "#FAF6F0",
    surface: "#FFFDF9",
    surfaceMuted: "#F2EAE0",
    border: "#DDD0BF",
    borderSubtle: "#EAE0D2",
    ink: "#221A14",
    inkMuted: "#57483B",
    inkSubtle: "#746254",
    railDark: "#241B15",
    railDarkEdge: "#140E0A",
    defaultAccent: "#B45309",
  },
  {
    id: "cobalt-blueprint",
    name: "Cobalt Blueprint",
    description: "Drafting cool paper with steel-navy structural ink.",
    canvas: "#F2F6FA",
    surface: "#FFFFFF",
    surfaceMuted: "#E6EEF6",
    border: "#C6D3E1",
    borderSubtle: "#DCE6F0",
    ink: "#10233A",
    inkMuted: "#43566C",
    inkSubtle: "#5D7086",
    railDark: "#10233A",
    railDarkEdge: "#081422",
    defaultAccent: "#1D4ED8",
  },
];

export const ACCENT_SWATCHES = [
  { name: "Terracotta", hex: "#B44C2A" },
  { name: "Petrol", hex: "#0E4D3E" },
  { name: "Indigo", hex: "#4F46E5" },
  { name: "Cobalt", hex: "#1D4ED8" },
  { name: "Crimson", hex: "#B42D2D" },
  { name: "Amber", hex: "#B45309" },
  { name: "Slate", hex: "#182026" },
  { name: "Forest", hex: "#166534" },
] as const;

export const RADIUS_OPTIONS: Array<{ id: ThemeRadius; label: string; px: string; cardPx: string }> =
  [
    { id: "none", label: "0", px: "0px", cardPx: "0px" },
    { id: "sm", label: "0.25", px: "4px", cardPx: "6px" },
    { id: "md", label: "0.5", px: "6px", cardPx: "8px" },
    { id: "lg", label: "0.75", px: "10px", cardPx: "12px" },
    { id: "xl", label: "1.0", px: "12px", cardPx: "16px" },
  ];

export const DENSITY_OPTIONS: Array<{ id: ThemeDensity; label: string; cellPy: string }> = [
  { id: "compact", label: "Compact", cellPy: "6px" },
  { id: "comfortable", label: "Default", cellPy: "10px" },
  { id: "spacious", label: "Spacious", cellPy: "14px" },
];

export const RAIL_MODE_OPTIONS: Array<{ id: ThemeRailMode; label: string }> = [
  { id: "dark", label: "Dark Rail" },
  { id: "muted", label: "Tinted Rail" },
  { id: "light", label: "Light Rail" },
];

export const FONT_MODE_OPTIONS: Array<{ id: ThemeFontMode; label: string; description: string }> = [
  { id: "civic", label: "Inter Tight", description: "Default architectural pairing" },
  { id: "clean", label: "Source Sans", description: "Uniform crisp UI sans" },
  { id: "mono-data", label: "System UI", description: "Native platform sans" },
];

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  preset: "civic-ledger",
  accentHex: "#B44C2A",
  radius: "md",
  density: "comfortable",
  railMode: "dark",
  fontMode: "civic",
};

function darkenHex(hex: string, amount = 0.14): string {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "#9A3E20";
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - amount)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - amount)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - amount)));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function getContrastingInk(hex: string): string {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "#FCFBF8";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.45 ? "#182026" : "#FCFBF8";
}

export function getAccentContrastRatio(accentHex: string): number {
  const clean = accentHex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 1;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lumA = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  const ink = getContrastingInk(accentHex);
  const lumB = ink === "#182026" ? 0.015 : 0.97;
  const [light, dark] = lumA > lumB ? [lumA, lumB] : [lumB, lumA];
  return Number(((light + 0.05) / (dark + 0.05)).toFixed(2));
}

export function getPresetById(id: ThemePresetId): ThemePresetDefinition {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0]!;
}

export function computeThemeCssVars(config: ThemeConfig): Record<string, string> {
  const preset = getPresetById(config.preset);
  const radius = RADIUS_OPTIONS.find((r) => r.id === config.radius) ?? RADIUS_OPTIONS[2]!;
  const density = DENSITY_OPTIONS.find((d) => d.id === config.density) ?? DENSITY_OPTIONS[1]!;
  const accent = /^#[0-9a-fA-F]{6}$/.test(config.accentHex)
    ? config.accentHex
    : preset.defaultAccent;
  const accentHover = darkenHex(accent, 0.14);
  const accentInk = getContrastingInk(accent);

  const railVars =
    config.railMode === "light"
      ? {
          "--q-rail": preset.surface,
          "--q-rail-edge": preset.border,
          "--q-rail-ink": preset.ink,
          "--q-rail-muted": preset.inkMuted,
          "--q-rail-subtle": preset.inkSubtle,
          "--q-rail-hover": preset.surfaceMuted,
          "--q-rail-box-bg": preset.canvas,
          "--q-rail-box-border": preset.border,
          "--q-rail-input-bg": preset.surface,
          "--q-rail-ring": accent,
          "--q-rail-danger": "#9B2626",
        }
      : config.railMode === "muted"
        ? {
            "--q-rail": preset.surfaceMuted,
            "--q-rail-edge": preset.border,
            "--q-rail-ink": preset.ink,
            "--q-rail-muted": preset.inkMuted,
            "--q-rail-subtle": preset.inkSubtle,
            "--q-rail-hover": preset.borderSubtle,
            "--q-rail-box-bg": preset.surface,
            "--q-rail-box-border": preset.border,
            "--q-rail-input-bg": preset.surface,
            "--q-rail-ring": accent,
            "--q-rail-danger": "#9B2626",
          }
        : {
            "--q-rail": preset.railDark,
            "--q-rail-edge": preset.railDarkEdge,
            "--q-rail-ink": "#FCFBF8",
            "--q-rail-muted": "#CBD2D7",
            "--q-rail-subtle": "#8E9AA3",
            "--q-rail-hover": "rgba(255, 255, 255, 0.08)",
            "--q-rail-box-bg": "rgba(255, 255, 255, 0.04)",
            "--q-rail-box-border": "rgba(255, 255, 255, 0.12)",
            "--q-rail-input-bg": preset.railDarkEdge,
            "--q-rail-ring": "#FCFBF8",
            "--q-rail-danger": "#F5B7B1",
          };

  const fontDisplay =
    config.fontMode === "clean"
      ? "var(--font-source-sans), ui-sans-serif, system-ui, sans-serif"
      : config.fontMode === "mono-data"
        ? "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        : "var(--font-inter-tight), var(--font-source-sans), ui-sans-serif, sans-serif";

  const fontBody =
    config.fontMode === "mono-data"
      ? "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
      : "var(--font-source-sans), ui-sans-serif, system-ui, sans-serif";

  return {
    "--q-canvas": preset.canvas,
    "--q-surface": preset.surface,
    "--q-surface-muted": preset.surfaceMuted,
    "--q-border": preset.border,
    "--q-border-subtle": preset.borderSubtle,
    "--q-ink": preset.ink,
    "--q-ink-muted": preset.inkMuted,
    "--q-ink-subtle": preset.inkSubtle,
    "--q-accent": accent,
    "--q-accent-hover": accentHover,
    "--q-accent-ink": accentInk,
    "--q-success": "#15534C",
    "--q-radius": radius.px,
    "--q-radius-card": radius.cardPx,
    "--q-cell-py": density.cellPy,
    "--q-font-display": fontDisplay,
    "--q-font-body": fontBody,
    ...railVars,
  };
}

export function applyThemeToDocument(config: ThemeConfig): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const vars = computeThemeCssVars(config);
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
  root.setAttribute("data-theme-preset", config.preset);
  root.setAttribute("data-theme-radius", config.radius);
  root.setAttribute("data-theme-density", config.density);
  root.setAttribute("data-theme-rail", config.railMode);
}

export function loadStoredTheme(): ThemeConfig {
  if (typeof window === "undefined") return DEFAULT_THEME_CONFIG;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ThemeConfig>;
    return {
      preset: THEME_PRESETS.some((p) => p.id === parsed.preset)
        ? (parsed.preset as ThemePresetId)
        : DEFAULT_THEME_CONFIG.preset,
      accentHex:
        typeof parsed.accentHex === "string" && /^#[0-9a-fA-F]{6}$/.test(parsed.accentHex)
          ? parsed.accentHex
          : DEFAULT_THEME_CONFIG.accentHex,
      radius: RADIUS_OPTIONS.some((r) => r.id === parsed.radius)
        ? (parsed.radius as ThemeRadius)
        : DEFAULT_THEME_CONFIG.radius,
      density: DENSITY_OPTIONS.some((d) => d.id === parsed.density)
        ? (parsed.density as ThemeDensity)
        : DEFAULT_THEME_CONFIG.density,
      railMode: RAIL_MODE_OPTIONS.some((r) => r.id === parsed.railMode)
        ? (parsed.railMode as ThemeRailMode)
        : DEFAULT_THEME_CONFIG.railMode,
      fontMode: FONT_MODE_OPTIONS.some((f) => f.id === parsed.fontMode)
        ? (parsed.fontMode as ThemeFontMode)
        : DEFAULT_THEME_CONFIG.fontMode,
    };
  } catch {
    return DEFAULT_THEME_CONFIG;
  }
}

export function saveStoredTheme(config: ThemeConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota / privacy mode errors cleanly.
  }
}

export function resetStoredTheme(): ThemeConfig {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // Ignore storage errors cleanly.
    }
  }
  applyThemeToDocument(DEFAULT_THEME_CONFIG);
  return DEFAULT_THEME_CONFIG;
}

export function generateThemeCssSnippet(config: ThemeConfig): string {
  const vars = computeThemeCssVars(config);
  const lines = Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`);
  return `:root {\n${lines.join("\n")}\n}`;
}
