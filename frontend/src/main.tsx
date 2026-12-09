import "@fontsource-variable/geist";
import "./styles.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Dashboard } from "./Dashboard";
import { ErrorBoundary } from "./ErrorBoundary";
import { Kiosk } from "./Kiosk";
import { applyTheme, storedTheme } from "./theme";

applyTheme(storedTheme()); // before first paint: no flash of the wrong theme

// Two screens, hash-routed: #/kiosk on the bin, anything else is the supervision dashboard.
function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const kiosk = hash === "#/kiosk";
  return <ErrorBoundary key={String(kiosk)} kiosk={kiosk}>{kiosk ? <Kiosk /> : <Dashboard />}</ErrorBoundary>;
}

createRoot(document.getElementById("root")!).render(<App />);
