import { useEffect, useState } from "react";

export type ThemePref = "system" | "light" | "dark";
const KEY = "smartwaste-theme";

/** "system" removes the attribute so prefers-color-scheme decides (styles.css). */
export function applyTheme(pref: ThemePref) {
  if (pref === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = pref;
}

// Storage can throw (private browsing, sandboxed iframe): the theme then simply isn't remembered.
export const storedTheme = (): ThemePref => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "dark"; // dark by default: the premium look
  } catch {
    return "dark";
  }
};

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(storedTheme);
  useEffect(() => {
    applyTheme(pref);
    try {
      localStorage.setItem(KEY, pref);
    } catch { /* not persisted */ }
  }, [pref]);
  return [pref, setPref] as const;
}
