import {
  ArrowDownToLine, CameraOff, CircleCheckBig, CircleHelp, Hand, type LucideIcon, OctagonAlert, RotateCw, ScanEye,
  ScanLine, Tag, WifiOff, Wrench,
} from "lucide-react";
import { useCamera, useConfig, useSystem } from "./api";
import { Logo } from "./Logo";
import { CATEGORY, isCategory, isLive, ORDER, screenFor } from "./model";
import { Twin } from "./Twin";

type View = { icon: LucideIcon; title: string; detail: string; tone?: "warn" | "danger" | "muted" };

/** Full-screen touch display mounted on the bin. Follows the backend state machine only: the return to the
 *  welcome screen happens when the backend goes back to IDLE after result_hold_s. */
export function Kiosk() {
  const { sys, online } = useSystem();
  const config = useConfig(online);
  const camera = useCamera(online);
  const cat = sys && isCategory(sys.category) ? CATEGORY[sys.category] : null;
  const screen = !online || !sys || !config ? "offline" : screenFor(sys.state, camera);
  const pct = Math.round((sys?.confidence ?? 0) * 100);

  const views: Record<string, View> = {
    offline: { icon: WifiOff, title: "Connexion au système", detail: "La borne se reconnecte automatiquement.", tone: "muted" },
    welcome: { icon: Hand, title: "Déposez votre déchet", detail: "" },
    analyzing: { icon: ScanLine, title: "Analyse en cours", detail: "Gardez la main hors du plateau." },
    result: { icon: Tag, title: cat?.label ?? "Classé", detail: `Reconnu à ${pct} %. Direction le bac ${cat?.bin}.` },
    rotating: { icon: RotateCw, title: `Vers le bac ${cat?.bin}`, detail: `${cat?.label}. Le plateau s'oriente.` },
    tilting: { icon: ArrowDownToLine, title: `Dépôt dans le bac ${cat?.bin}`, detail: `${cat?.label}. Le plateau s'incline.` },
    done: { icon: CircleCheckBig, title: "Merci, c'est trié", detail: cat ? `${cat.label}, bac ${cat.bin}.` : "" },
    uncertain: { icon: CircleHelp, title: "Objet non reconnu", detail: "Retournez-le ou recentrez-le. Le plateau reste immobile.", tone: "warn" },
    occupied: { icon: Hand, title: "Retirez l'objet", detail: "Il a déjà été analysé. Retirez-le pour un nouveau dépôt.", tone: "warn" },
    shifted: { icon: ScanEye, title: "Tri en pause", detail: "La caméra ne voit plus le plateau comme prévu. Un responsable va la recaler.", tone: "warn" },
    camera: { icon: CameraOff, title: "Tri en pause", detail: "La caméra ne répond plus. Reconnexion automatique, le plateau reste immobile.", tone: "warn" },
    maintenance: { icon: Wrench, title: "Maintenance", detail: "Le plateau revient en position de départ.", tone: "warn" },
    error: { icon: OctagonAlert, title: "Tri en pause", detail: "Un problème matériel a été détecté. Le plateau reste immobile jusqu'à l'intervention d'un responsable.", tone: "danger" },
  };
  const v = views[screen] ?? views.error;
  const Icon = v.icon;
  const showCat = cat && ["result", "rotating", "tilting", "done"].includes(screen);

  return (
    <main className={`kiosk screen-${screen}`}>
      <header className="kiosk-head">
        <Logo />
        {config?.mode === "simulation" && <span className="badge tone-info">Démonstration, mécanisme simulé</span>}
      </header>

      <div className="kiosk-stage">
        {sys && config ? <Twin sys={sys} config={config} live={isLive(camera)} /> : <div className="kiosk-placeholder" />}
      </div>

      <section className={`plate-sign ${v.tone ?? ""}`} data-cat={showCat ? sys?.category : undefined} aria-live="polite">
        {showCat && <span className="plate-num" aria-hidden key={cat.bin}>{cat.bin}</span>}
        <div className="plate-copy" key={screen}>
          <span className="plate-icon"><Icon aria-hidden size={28} strokeWidth={1.75} /></span>
          <h1>{v.title}</h1>
          {v.detail && <p>{v.detail}</p>}
          {screen === "welcome" && (
            <ol className="plate-steps">
              <li>Posez un seul objet au centre du plateau</li>
              <li>Retirez la main</li>
              <li>Le plateau l'envoie dans le bon bac</li>
            </ol>
          )}
          {screen === "result" && (
            <div className="meter" role="meter" aria-label="Confiance" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ transform: `scaleX(${pct / 100})` }} />
            </div>
          )}
        </div>
      </section>

      <ol className="kiosk-bins" aria-label="Les quatre bacs">
        {ORDER.map((c) => (
          <li key={c} className={showCat && sys?.category === c ? "is-active" : ""}
            style={{ "--c": CATEGORY[c].color } as React.CSSProperties}>
            <b>{CATEGORY[c].bin}</b>
            <span>{CATEGORY[c].label}<small>{CATEGORY[c].examples}</small></span>
          </li>
        ))}
      </ol>
    </main>
  );
}
