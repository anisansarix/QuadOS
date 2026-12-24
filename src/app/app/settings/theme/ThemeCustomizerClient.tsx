"use client";

import { Check, Copy, RotateCcw, Save } from "lucide-react";
import { useState } from "react";

import { useTheme } from "@/components/theme/ThemeProvider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ACCENT_SWATCHES,
  DEFAULT_THEME_CONFIG,
  DENSITY_OPTIONS,
  FONT_MODE_OPTIONS,
  generateThemeCssSnippet,
  getAccentContrastRatio,
  RAIL_MODE_OPTIONS,
  RADIUS_OPTIONS,
  THEME_PRESETS,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ThemeCustomizerClient() {
  const { theme, updateTheme, saveTheme, resetTheme } = useTheme();
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedCss, setCopiedCss] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [customHex, setCustomHex] = useState(theme.accentHex);
  const contrastRatio = getAccentContrastRatio(theme.accentHex);

  function handlePresetSelect(presetId: (typeof THEME_PRESETS)[number]["id"]) {
    const preset = THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setCustomHex(preset.defaultAccent);
    updateTheme({ preset: preset.id, accentHex: preset.defaultAccent });
    setSavedNotice(false);
  }

  function handleAccentSelect(hex: string) {
    setCustomHex(hex);
    updateTheme({ accentHex: hex });
    setSavedNotice(false);
  }

  function handleCustomHexChange(value: string) {
    setCustomHex(value);
    if (/^#[0-9a-fA-F]{6}$/.test(value)) {
      updateTheme({ accentHex: value.toUpperCase() });
      setSavedNotice(false);
    }
  }

  function handleSave() {
    saveTheme();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  }

  function handleReset() {
    resetTheme();
    setCustomHex(DEFAULT_THEME_CONFIG.accentHex);
    setSavedNotice(false);
    setCopyError(false);
  }

  async function handleCopyCss() {
    const css = generateThemeCssSnippet(theme);
    try {
      await navigator.clipboard.writeText(css);
      setCopyError(false);
      setCopiedCss(true);
      setTimeout(() => setCopiedCss(false), 2000);
    } catch {
      setCopiedCss(false);
      setCopyError(true);
    }
  }

  const cssSnippet = generateThemeCssSnippet(theme);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--q-border)] pb-5">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-3xl font-semibold tracking-[-0.025em] text-[var(--q-ink)]">
            Appearance &amp; Theme
          </h1>
          <p className="mt-1 text-sm text-[var(--q-ink-muted)]">
            Customize colors, rail style, corner radius, typography, and table density live across
            QuadOS. Saved locally in your browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleReset}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Default
          </Button>
          <Button size="sm" onClick={handleSave}>
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            {savedNotice ? "Saved" : "Save Theme"}
          </Button>
        </div>
      </div>

      {savedNotice ? (
        <Alert variant="success">
          Theme saved to this browser. Your preferences will persist automatically on refresh.
        </Alert>
      ) : null}
      {copyError ? (
        <Alert variant="destructive">
          Clipboard permission blocked. Copy the CSS tokens manually from the panel on the right.
        </Alert>
      ) : null}
      {contrastRatio < 4.5 ? (
        <Alert variant="warning">
          Selected accent has low contrast ({contrastRatio}:1) against button text. Choose a darker
          or higher-contrast color for WCAG AA legibility.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.15fr_1fr]">
        <div className="space-y-5">
          <Card>
            <CardHeader className="border-b border-[var(--q-border-subtle)] pb-3.5">
              <CardTitle>Color Preset</CardTitle>
              <CardDescription className="text-xs">
                Switch the entire canvas, paper, border, and ink palette in one click.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 pt-4 sm:grid-cols-2">
              {THEME_PRESETS.map((preset) => {
                const selected = theme.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetSelect(preset.id)}
                    aria-pressed={selected}
                    className={cn(
                      "flex flex-col gap-2 rounded-[var(--q-radius)] border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-[var(--q-accent)] focus-visible:outline-none",
                      selected
                        ? "border-[var(--q-accent)] bg-[var(--q-surface-muted)]"
                        : "border-[var(--q-border)] bg-[var(--q-surface)] hover:bg-[var(--q-canvas)]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--q-ink)]">
                        {preset.name}
                      </span>
                      <div className="flex items-center -space-x-1">
                        {[preset.railDark, preset.canvas, preset.defaultAccent].map((hex, idx) => (
                          <span
                            key={`${preset.id}-${idx}`}
                            className="h-4 w-4 rounded-full border border-black/15"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="text-xs text-[var(--q-ink-muted)]">{preset.description}</p>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[var(--q-border-subtle)] pb-3.5">
              <CardTitle>Primary Accent</CardTitle>
              <CardDescription className="text-xs">
                Applied to primary buttons, active sidebar items, and keyboard focus rings.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ACCENT_SWATCHES.map((swatch) => {
                  const active = theme.accentHex.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => handleAccentSelect(swatch.hex)}
                      aria-pressed={active}
                      className={cn(
                        "flex items-center gap-2 rounded-[var(--q-radius)] border px-2.5 py-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--q-accent)] focus-visible:outline-none",
                        active
                          ? "border-[var(--q-ink)] bg-[var(--q-surface-muted)] text-[var(--q-ink)]"
                          : "border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink-muted)] hover:text-[var(--q-ink)]",
                      )}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <span className="truncate">{swatch.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Label htmlFor="custom-accent-hex" className="text-xs">
                  Custom Hex
                </Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Pick custom accent color"
                    value={/^#[0-9a-fA-F]{6}$/.test(customHex) ? customHex : theme.accentHex}
                    onChange={(e) => handleAccentSelect(e.target.value.toUpperCase())}
                    className="h-9 w-10 cursor-pointer rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface)] p-0.5"
                  />
                  <Input
                    id="custom-accent-hex"
                    value={customHex}
                    onChange={(e) => handleCustomHexChange(e.target.value)}
                    placeholder="#B44C2A"
                    className="w-28 font-mono text-xs uppercase"
                    maxLength={7}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[var(--q-border-subtle)] pb-3.5">
              <CardTitle>Layout, Radius &amp; Typography</CardTitle>
              <CardDescription className="text-xs">
                Fine-tune sidebar tone, corner sharpness, table density, and display font.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 pt-4">
              <div className="space-y-2">
                <Label>Sidebar Rail Style</Label>
                <div className="grid grid-cols-3 gap-2">
                  {RAIL_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        updateTheme({ railMode: opt.id });
                        setSavedNotice(false);
                      }}
                      aria-pressed={theme.railMode === opt.id}
                      className={cn(
                        "rounded-[var(--q-radius)] border px-3 py-2 text-xs font-semibold transition-colors",
                        theme.railMode === opt.id
                          ? "border-[var(--q-accent)] bg-[var(--q-accent)] text-[#FCFBF8]"
                          : "border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)] hover:bg-[var(--q-surface-muted)]",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Corner Radius (rem)</Label>
                <div className="grid grid-cols-5 gap-2">
                  {RADIUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        updateTheme({ radius: opt.id });
                        setSavedNotice(false);
                      }}
                      aria-pressed={theme.radius === opt.id}
                      className={cn(
                        "rounded-[var(--q-radius)] border px-2 py-2 font-mono text-xs font-semibold transition-colors",
                        theme.radius === opt.id
                          ? "border-[var(--q-accent)] bg-[var(--q-accent)] text-[#FCFBF8]"
                          : "border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)] hover:bg-[var(--q-surface-muted)]",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Table Density</Label>
                <div className="grid grid-cols-3 gap-2">
                  {DENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        updateTheme({ density: opt.id });
                        setSavedNotice(false);
                      }}
                      aria-pressed={theme.density === opt.id}
                      className={cn(
                        "rounded-[var(--q-radius)] border px-3 py-2 text-xs font-semibold transition-colors",
                        theme.density === opt.id
                          ? "border-[var(--q-accent)] bg-[var(--q-accent)] text-[#FCFBF8]"
                          : "border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)] hover:bg-[var(--q-surface-muted)]",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Heading Font</Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {FONT_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        updateTheme({ fontMode: opt.id });
                        setSavedNotice(false);
                      }}
                      aria-pressed={theme.fontMode === opt.id}
                      className={cn(
                        "rounded-[var(--q-radius)] border px-3 py-2 text-left transition-colors",
                        theme.fontMode === opt.id
                          ? "border-[var(--q-accent)] bg-[var(--q-surface-muted)]"
                          : "border-[var(--q-border)] bg-[var(--q-surface)] hover:bg-[var(--q-canvas)]",
                      )}
                    >
                      <p className="text-xs font-semibold text-[var(--q-ink)]">{opt.label}</p>
                      <p className="text-[11px] text-[var(--q-ink-muted)]">{opt.description}</p>
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5 xl:sticky xl:top-6 xl:self-start">
          <Card>
            <CardHeader className="border-b border-[var(--q-border-subtle)] pb-3.5">
              <CardTitle>Live Preview</CardTitle>
              <CardDescription className="text-xs">
                Sample ERP components rendered with your active tokens (synthetic demo data).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm">New Tax Invoice</Button>
                <Button size="sm" variant="outline">
                  Export GSTR-1
                </Button>
                <Button size="sm" variant="secondary">
                  Record Receipt
                </Button>
                <Button size="sm" variant="ghost">
                  Cancel
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success">POSTED</Badge>
                <Badge variant="warning">PARTIAL</Badge>
                <Badge variant="outline">DRAFT</Badge>
                <Badge variant="destructive">VOID</Badge>
              </div>

              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--q-radius-card)] border border-[var(--q-border)] bg-[var(--q-border)]">
                <div className="bg-[var(--q-surface)] p-3.5">
                  <p className="text-[10px] font-semibold tracking-wider text-[var(--q-ink-subtle)] uppercase">
                    Receivables
                  </p>
                  <p className="mt-1 font-[family-name:var(--q-font-display)] text-xl font-semibold text-[var(--q-ink)]">
                    ₹18,42,650.00
                  </p>
                </div>
                <div className="bg-[var(--q-surface)] p-3.5">
                  <p className="text-[10px] font-semibold tracking-wider text-[var(--q-ink-subtle)] uppercase">
                    Net Output GST
                  </p>
                  <p className="mt-1 font-[family-name:var(--q-font-display)] text-xl font-semibold text-[var(--q-ink)]">
                    ₹3,24,180.00
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="preview-customer-input">Sample Customer GSTIN</Label>
                <Input
                  id="preview-customer-input"
                  defaultValue="27AABCM1429B1Z5"
                  className="font-mono text-xs"
                />
              </div>

              <div className="overflow-hidden rounded-[var(--q-radius)] border border-[var(--q-border)]">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-[var(--q-border)] bg-[var(--q-surface-muted)] text-[10px] font-semibold tracking-wider text-[var(--q-ink-muted)] uppercase">
                    <tr>
                      <th className="px-3 py-2">Invoice</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">INR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--q-border-subtle)] bg-[var(--q-surface)]">
                    <tr>
                      <td className="px-3 py-[var(--q-cell-py)] font-mono font-medium text-[var(--q-ink)]">
                        MH/26-27/0126
                      </td>
                      <td className="px-3 py-[var(--q-cell-py)]">
                        <Badge variant="success">POSTED</Badge>
                      </td>
                      <td className="px-3 py-[var(--q-cell-py)] text-right font-mono text-[var(--q-ink)]">
                        ₹4,82,620.00
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-[var(--q-cell-py)] font-mono font-medium text-[var(--q-ink)]">
                        MH/26-27/0125
                      </td>
                      <td className="px-3 py-[var(--q-cell-py)]">
                        <Badge variant="warning">PARTIAL</Badge>
                      </td>
                      <td className="px-3 py-[var(--q-cell-py)] text-right font-mono text-[var(--q-ink)]">
                        ₹2,14,000.00
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-[var(--q-border-subtle)] pb-3">
              <div>
                <CardTitle className="text-sm">Generated CSS Tokens</CardTitle>
                <CardDescription className="text-xs">
                  Copy into globals.css for self-hosted defaults.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={handleCopyCss}>
                {copiedCss ? (
                  <Check className="h-3.5 w-3.5 text-[var(--q-success)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedCss ? "Copied" : "Copy CSS"}
              </Button>
            </CardHeader>
            <CardContent className="pt-3">
              <pre className="max-h-52 overflow-auto rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--q-ink)]">
                {cssSnippet}
              </pre>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
