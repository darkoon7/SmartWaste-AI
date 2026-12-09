import { CameraOff, CircleHelp, Hand, type LucideIcon, OctagonAlert, ScanEye, WifiOff, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { useCamera, useConfig, useSystem } from "./api";
import { Logo } from "./Logo";
import { Mascot, type Mood } from "./Mascot";
import { binVars, CATEGORY, isCategory, isLive, ORDER, screenFor } from "./model";
import { BIN_ICON, Twin } from "./Twin";

type View = { title: string; detail: string; icon?: LucideIcon; tone?: "warn" | "danger" | "muted" };
const SORTING: View = { title: "Tri automatique en cours", detail: "Le mécanisme s'occupe du reste." };
const WELCOME_SWAP_MS = 6000;
const MOOD: Record<string, Mood> = {
  analyzing: "think", result: "thumbs", rotating: "watch", tilting: "watch", done: "cheer", uncertain: "puzzled", occupied: "puzzled",
};
const LEAVES = [[-98, -44, -55], [94, -70, 40], [104, 36, 110], [-92, 60, -125], [-26, -108, -12], [36, 104, 165]];

/** Full-screen display on the machine, after the user's flyer: the screen guides, the machine sorts.
 *  Follows the backend state machine only: back to the welcome screen when the backend returns to IDLE. */
export function Kiosk() {
  const { sys, online } = useSystem();
  const config = useConfig(online);
  const camera = useCamera(online);
  const cat = sys && isCategory(sys.category) ? sys.category : null;
  const screen = !online || !sys || !config ? "offline" : screenFor(sys.state, camera);
  const pct = Math.round((sys?.confidence ?? 0) * 100);

  // While idle, the flyer's first two screens take turns: the greeting, then the gesture.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), WELCOME_SWAP_MS);
    return () => clearInterval(id);
  }, []);
  const place = tick % 2 === 1;

  const views: Record<string, View> = {
    offline: { icon: WifiOff, title: "Connexion au système", detail: "La borne se reconnecte automatiquement.", tone: "muted" },
    welcome: place
      ? { title: "Posez votre déchet", detail: "Un seul objet au centre du socle, puis retirez la main." }
      : { title: "Bonjour !", detail: "Prêt à faire un geste pour la planète ?" },
    analyzing: { title: "J'analyse votre déchet…", detail: "Patientez un instant." },
    result: {
      title: cat ? CATEGORY[cat].found : "Déchet reconnu",
      detail: cat ? `Destination : compartiment ${CATEGORY[cat].short}.` : "",
    },
    rotating: SORTING,
    tilting: SORTING,
    done: { title: "Merci !", detail: "Votre déchet a été trié." },
    uncertain: { icon: CircleHelp, title: "Je ne reconnais pas cet objet", detail: "Retournez-le ou recentrez-le. Le socle reste immobile.", tone: "warn" },
    occupied: { icon: Hand, title: "Retirez l'objet", detail: "Je l'ai déjà analysé. Retirez-le pour un nouveau dépôt.", tone: "warn" },
    shifted: { icon: ScanEye, title: "Tri en pause", detail: "La caméra ne voit plus le socle comme prévu. Un responsable va la recaler.", tone: "warn" },
    camera: { icon: CameraOff, title: "Tri en pause", detail: "La caméra ne répond plus. Reconnexion automatique, le socle reste immobile.", tone: "warn" },
    maintenance: { icon: Wrench, title: "Maintenance", detail: "Le socle revient en position de départ.", tone: "warn" },
    error: { icon: OctagonAlert, title: "Tri en pause", detail: "Un problème matériel a été détecté. Le socle reste immobile jusqu'à l'intervention d'un responsable.", tone: "danger" },
  };
  const v = views[screen] ?? views.error;
  const Icon = v.icon;
  const showCat = cat && ["result", "rotating", "tilting", "done"].includes(screen) ? cat : null;
  const CatIcon = showCat && BIN_ICON[showCat];
  const mood: Mood = screen === "welcome" ? (place ? "point" : "wave") : MOOD[screen] ?? "concern";

  return (
    <main className={`kiosk screen-${screen}`}>
      <header className="kiosk-head">
        <Logo />
        {config?.mode === "simulation" && <span className="badge tone-info">Démonstration, mécanisme simulé</span>}
      </header>

      <div className="kiosk-left">
      <section className={`kiosk-copy ${v.tone ?? ""}`} aria-live="polite" key={`${screen}${screen === "welcome" ? +place : ""}`}
        style={showCat ? binVars(showCat) : undefined}>
        {Icon && <span className="kiosk-icon"><Icon aria-hidden size={32} strokeWidth={1.75} /></span>}
        <h1>{v.title}</h1>
        {v.detail && <p>{v.detail}</p>}
        {showCat && CatIcon && (
          <span className="kiosk-pill"><b><CatIcon aria-hidden strokeWidth={2} /></b>{CATEGORY[showCat].short}</span>
        )}
        {screen === "result" && (
          <div className="meter-wrap">
            <span>Confiance {pct} %</span>
            <div className="meter" role="meter" aria-label="Confiance" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ transform: `scaleX(${pct / 100})` }} />
            </div>
          </div>
        )}
        {screen === "done" && <p className="kiosk-next">Prêt pour le suivant.</p>}
      </section>
      {/* Outside the keyed section: stays mounted, so the arms move from one pose to the next. */}
      <Mascot mood={mood} />
      </div>

      <div className="kiosk-stage">
        {screen === "done" ? (
          <svg viewBox="-125 -125 250 250" className="done-mark" aria-hidden>
            {LEAVES.map(([x, y, a], i) => (
              <g key={i} transform={`translate(${x} ${y}) rotate(${a})`}>
                <path className="done-leaf" d="M0 0C-8-9-8-21 0-30 8-21 8-9 0 0Z" style={{ animationDelay: `${200 + i * 60}ms` }} />
              </g>
            ))}
            <circle r={72} className="done-disc" />
            <path d="M-32 2-9 25 34-22" className="done-tick" />
          </svg>
        ) : sys && config ? (
          <Twin sys={sys} config={config} live={isLive(camera)} />
        ) : (
          <div className="kiosk-placeholder" />
        )}
      </div>

      <ol className="kiosk-bins" aria-label="Les quatre compartiments">
        {ORDER.map((c) => {
          const BinIcon = BIN_ICON[c];
          return (
            <li key={c} className={showCat === c ? "is-active" : ""} style={binVars(c)}>
              <b><BinIcon aria-hidden size={22} strokeWidth={2} /></b>
              <span>{CATEGORY[c].label}<small>{CATEGORY[c].examples}</small></span>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
