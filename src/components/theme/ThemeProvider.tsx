"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import {
  applyThemeToDocument,
  DEFAULT_THEME_CONFIG,
  loadStoredTheme,
  resetStoredTheme,
  saveStoredTheme,
  THEME_STORAGE_KEY,
  type ThemeConfig,
} from "@/lib/theme";

interface ThemeContextValue {
  theme: ThemeConfig;
  setTheme: (next: ThemeConfig) => void;
  updateTheme: (patch: Partial<ThemeConfig>) => void;
  saveTheme: (next?: ThemeConfig) => void;
  resetTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeConfig>(DEFAULT_THEME_CONFIG);

  useEffect(() => {
    const stored = loadStoredTheme();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setThemeState(stored);
    applyThemeToDocument(stored);

    function handleStorage(event: StorageEvent) {
      if (event.key === THEME_STORAGE_KEY) {
        const refreshed = loadStoredTheme();
        setThemeState(refreshed);
        applyThemeToDocument(refreshed);
      }
    }

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  function setTheme(next: ThemeConfig) {
    setThemeState(next);
    applyThemeToDocument(next);
  }

  function updateTheme(patch: Partial<ThemeConfig>) {
    setThemeState((prev) => {
      const next = { ...prev, ...patch };
      applyThemeToDocument(next);
      return next;
    });
  }

  function saveTheme(next?: ThemeConfig) {
    const target = next ?? theme;
    setThemeState(target);
    applyThemeToDocument(target);
    saveStoredTheme(target);
  }

  function resetTheme() {
    const reset = resetStoredTheme();
    setThemeState(reset);
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme, updateTheme, saveTheme, resetTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
}
