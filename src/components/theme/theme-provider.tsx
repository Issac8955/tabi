"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  buildThemeCookieString,
  parseThemePreference,
  readThemeFromCookieHeader,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemPrefersDark(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyThemeToDocument(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  const resolved = resolveTheme(preference, systemPrefersDark);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle("dark", resolved === "dark");
    root.setAttribute("data-theme-preference", preference);
    root.setAttribute("data-theme-resolved", resolved);
  }
  return resolved;
}

function persistThemePreference(preference: ThemePreference): void {
  if (typeof document !== "undefined") {
    document.cookie = buildThemeCookieString(preference);
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }
}

function readClientStoredPreference(): ThemePreference | null {
  if (typeof document !== "undefined") {
    const cookieVal = document.cookie
      ? readThemeFromCookieHeader(document.cookie)
      : null;
    if (
      cookieVal &&
      /(?:^|;\s*)tabi_theme=/.test(document.cookie)
    ) {
      return cookieVal;
    }
  }
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored) {
        return parseThemePreference(stored);
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return null;
}

export function ThemeProvider({
  initialPreference,
  children,
}: {
  initialPreference: ThemePreference;
  children: React.ReactNode;
}) {
  const normalizedInitial = parseThemePreference(initialPreference);
  const [preference, setPreferenceState] =
    useState<ThemePreference>(normalizedInitial);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(
    normalizedInitial === "dark" ? "dark" : "light",
  );

  const setPreference = useCallback((next: ThemePreference) => {
    const safe = parseThemePreference(next);
    const resolved = applyThemeToDocument(safe, getSystemPrefersDark());
    persistThemePreference(safe);
    setPreferenceState(safe);
    setResolvedTheme(resolved);
  }, []);

  useEffect(() => {
    const clientPref = readClientStoredPreference() ?? normalizedInitial;
    const resolved = applyThemeToDocument(clientPref, getSystemPrefersDark());
    persistThemePreference(clientPref);
    setPreferenceState(clientPref);
    setResolvedTheme(resolved);
  }, [normalizedInitial]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = () => {
      if (preference !== "system") {
        return;
      }
      const nextResolved = applyThemeToDocument("system", mediaQuery.matches);
      setResolvedTheme(nextResolved);
    };

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleMediaChange);
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) {
        return;
      }
      const nextPref = parseThemePreference(event.newValue);
      const nextResolved = applyThemeToDocument(nextPref, mediaQuery.matches);
      if (typeof document !== "undefined") {
        document.cookie = buildThemeCookieString(nextPref);
      }
      setPreferenceState(nextPref);
      setResolvedTheme(nextResolved);
    };

    window.addEventListener("storage", handleStorage);

    return () => {
      if (typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", handleMediaChange);
      }
      window.removeEventListener("storage", handleStorage);
    };
  }, [preference]);

  return (
    <ThemeContext.Provider value={{ preference, resolvedTheme, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      preference: "system",
      resolvedTheme: "light",
      setPreference: () => {},
    };
  }
  return ctx;
}
