export const THEME_COOKIE_NAME = "tabi_theme";
export const THEME_STORAGE_KEY = "tabi:theme";
export const THEME_COOKIE_MAX_AGE = 31536000;

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

/**
 * Validates and normalizes any raw theme value to a valid ThemePreference.
 * Unknown, malformed, or missing inputs safely fall back to "system".
 */
export function parseThemePreference(raw: unknown): ThemePreference {
  if (typeof raw !== "string") {
    return "system";
  }

  const normalized = raw.trim().toLowerCase();
  if (normalized === "light" || normalized === "dark" || normalized === "system") {
    return normalized;
  }

  return "system";
}

/**
 * Resolves a 3-state preference into the concrete applied theme.
 */
export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "dark") {
    return "dark";
  }
  if (preference === "light") {
    return "light";
  }
  return systemPrefersDark ? "dark" : "light";
}

/**
 * Builds a device-only document.cookie assignment string for tabi_theme.
 */
export function buildThemeCookieString(preference: ThemePreference): string {
  const safe = parseThemePreference(preference);
  return `${THEME_COOKIE_NAME}=${safe}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;
}

/**
 * Parses a raw Cookie header string and extracts the validated tabi_theme preference.
 */
export function readThemeFromCookieHeader(
  cookieHeader: string | null | undefined,
): ThemePreference {
  if (!cookieHeader || typeof cookieHeader !== "string") {
    return "system";
  }

  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = pair.slice(0, eqIndex).trim();
    if (key !== THEME_COOKIE_NAME) {
      continue;
    }

    const rawValue = pair.slice(eqIndex + 1).trim();
    try {
      return parseThemePreference(decodeURIComponent(rawValue));
    } catch {
      return parseThemePreference(rawValue);
    }
  }

  return "system";
}

/**
 * Generates a compact, deterministic inline script injected in <head> to prevent
 * FOUC before first paint for "system" mode and offline cached shells.
 */
export function buildThemeInitScript(): string {
  return `(function(){try{var d=document.documentElement;var pref=null;var m=document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE_NAME}=([^;]+)/);if(m&&m[1]){try{pref=decodeURIComponent(m[1]);}catch(e){pref=m[1];}}if(!pref){try{pref=window.localStorage.getItem("${THEME_STORAGE_KEY}");}catch(e){}}if(!pref){pref=d.getAttribute("data-theme-preference");}pref=typeof pref==="string"?pref.trim().toLowerCase():"system";if(pref!=="light"&&pref!=="dark"&&pref!=="system"){pref="system";}var sysDark=typeof window.matchMedia==="function"&&window.matchMedia("(prefers-color-scheme: dark)").matches;var isDark=pref==="dark"||(pref==="system"&&sysDark);d.classList.toggle("dark",isDark);d.setAttribute("data-theme-preference",pref);d.setAttribute("data-theme-resolved",isDark?"dark":"light");}catch(e){}})();`;
}
