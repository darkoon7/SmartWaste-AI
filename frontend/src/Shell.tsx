// App shell shared by the supervision pages: a sidebar (navigation, live status, theme) and an inset main panel.
import { Box, Clapperboard, LayoutDashboard, type LucideIcon, Monitor, MonitorSmartphone, Moon, Sun } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Logo } from "./Logo";
import { type ThemePref, useTheme } from "./theme";

const NAV: [href: string, label: string, icon: LucideIcon, key: string][] = [
  ["#/", "Supervision", LayoutDashboard, "1"],
  ["#/machine", "Vue machine", Box, "2"],
  ["#/kiosk", "Écran de la borne", MonitorSmartphone, "3"],
  ["#/blueprint", "Film blueprint", Clapperboard, "4"],
];
const THEMES: ThemePref[] = ["system", "light", "dark"];
const THEME_UI = { system: [Monitor, "système"], light: [Sun, "clair"], dark: [Moon, "sombre"] } as const;

export function Shell({ title, status, online, simulation, actions, children }: {
  title: string; status: string; online: boolean; simulation?: boolean; actions?: ReactNode; children: ReactNode;
}) {
  const [theme, setTheme] = useTheme();
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  const [ThemeIcon, themeName] = THEME_UI[theme];
  const here = location.hash.startsWith("#/") && location.hash !== "#/" ? location.hash : "#/";

  // Keys 1 to 4 switch pages, unless the user is typing or holding a modifier.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.("input, textarea, select, [contenteditable]")) return;
      const item = NAV.find((n) => n[3] === e.key);
      if (item) location.hash = item[0];
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);

  return (
    <div className="shell">
      <aside className="side">
        <a className="side-logo" href="#/" aria-label="SmartWaste AI, supervision"><Logo /></a>
        <nav aria-label="Pages">
          <ul className="side-nav">
            {NAV.map(([href, label, Icon, key]) => (
              <li key={href}>
                <a href={href} aria-current={here === href ? "page" : undefined} title={label}>
                  <Icon aria-hidden size={16} />
                  <span className="side-label">{label}</span>
                  <kbd aria-hidden>{key}</kbd>
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="side-foot">
          <p className={`side-status${online ? "" : " is-off"}`}>
            <span className="pulse" aria-hidden />
            <span className="side-label"><b>{online ? "Connecté" : "Hors ligne"}</b>{online && <span>{status}</span>}</span>
          </p>
          {simulation !== undefined && (
            <p className="side-mode side-label">{simulation ? "Mode simulation" : "Mode matériel"}</p>
          )}
          <button className="side-theme" onClick={() => setTheme(next)}
            aria-label={`Thème ${themeName}. Passer au thème ${THEME_UI[next][1]}`} title={`Thème ${themeName}`}>
            <ThemeIcon aria-hidden size={16} /><span className="side-label">Thème {themeName}</span>
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="page-head">
          <h1><span className="crumb">SmartWaste AI</span><span className="crumb-sep" aria-hidden>/</span>{title}</h1>
          {actions && <div className="page-actions">{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  );
}
