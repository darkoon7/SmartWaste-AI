import "@fontsource-variable/geist";
import "./styles.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Dashboard } from "./Dashboard";
import { ErrorBoundary } from "./ErrorBoundary";
import { Kiosk } from "./Kiosk";
import { applyTheme, storedTheme } from "./theme";

// three.js is heavy: only the machine view loads it, the kiosk and dashboard stay light.
const Machine = lazy(() => import("./Machine").then((m) => ({ default: m.Machine })));
const Blueprint = lazy(() => import("./Blueprint").then((m) => ({ default: m.Blueprint })));

applyTheme(storedTheme()); // before first paint: no flash of the wrong theme

// Pointer spotlight: cards and tiles light up where the pointer is (styles.css, .card / .spot ::before).
addEventListener("pointermove", (e) => {
  const el = (e.target as Element | null)?.closest?.(".spot, .card") as HTMLElement | null;
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${e.clientX - r.left}px`);
  el.style.setProperty("--my", `${e.clientY - r.top}px`);
}, { passive: true });

// Hash-routed: #/kiosk on the bin, #/machine the live camera and 3D machine, #/blueprint the blueprint film, anything else the supervision dashboard.
function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const kiosk = hash === "#/kiosk";
  const page = kiosk ? <Kiosk /> : hash === "#/machine" ? <Suspense><Machine /></Suspense>
    : hash.startsWith("#/blueprint") ? <Suspense><Blueprint /></Suspense> : <Dashboard />;
  return <ErrorBoundary key={hash} kiosk={kiosk}>{page}</ErrorBoundary>;
}

createRoot(document.getElementById("root")!).render(<App />);
