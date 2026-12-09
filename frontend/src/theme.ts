import { useEffect, useState } from "react";

export type ThemePref = "system" | "light" | "dark";
const KEY = "smartwaste-theme";

const dark = matchMedia("(prefers-color-scheme: dark)");
let following = false;
const followSystem = () => { document.documentElement.dataset.theme = dark.matches ? "dark" : "light"; };

/** Always sets data-theme, so styles.css holds the dark palette once. "system" follows the OS live. */
export function applyTheme(pref: ThemePref) {
  if (pref === "system") followSystem();
  else document.documentElement.dataset.theme = pref;
  if ((pref === "system") !== following) {
    following = pref === "system";
    if (following) dark.addEventListener("change", followSystem);
    else dark.removeEventListener("change", followSystem);
  }
}

// Storage can throw (private browsing, sandboxed iframe): the theme then simply isn't remembered.
export const storedTheme = (): ThemePref => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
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
