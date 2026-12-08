import { useConfig, useSystem } from "./api";
import { Logo } from "./Logo";
import { Twin } from "./Twin";
import { CATEGORY, isCategory, screenFor } from "./model";

const pct = (c?: number | null) => (c == null ? "" : `${Math.round(c * 100)} %`);

/** User-facing screen mounted on the bin. Follows the backend state machine only. */
export function Kiosk() {
  const { sys, online } = useSystem();
  const config = useConfig(online);
  const cat = sys && isCategory(sys.category) ? CATEGORY[sys.category] : null;

  let title: string;
  let detail: string;
  let tone = "";
  if (!online || !sys || !config) {
    [title, detail, tone] = ["Connexion au système…", "La poubelle se reconnecte automatiquement.", "muted"];
  } else {
    switch (screenFor(sys.state)) {
      case "welcome":
        [title, detail] = ["Posez votre déchet sur le plateau", "Un seul objet à la fois. Le tri se fait tout seul."];
        break;
      case "analyzing":
        [title, detail] = ["Analyse en cours", "Retirez votre main du plateau."];
        break;
      case "result":
        [title, detail] = [cat?.label ?? "Classé", `Reconnu avec ${pct(sys.confidence)} de confiance. Direction le bac ${cat?.bin}.`];
        break;
      case "rotating":
        [title, detail] = [`Direction le bac ${cat?.bin}`, cat?.label ?? ""];
        break;
      case "tilting":
        [title, detail] = [`Dépôt dans le bac ${cat?.bin}`, cat?.label ?? ""];
        break;
      case "done":
        [title, detail] = ["Merci, c'est trié", cat ? `${cat.label}, bac ${cat.bin}.` : ""];
        break;
      case "uncertain":
        [title, detail, tone] = ["Objet non reconnu", "Retournez-le ou recentrez-le sur le plateau. Le plateau ne bouge pas.", "warn"];
        break;
      case "maintenance":
        [title, detail, tone] = ["Maintenance en cours", "Le plateau revient en position de départ.", "warn"];
        break;
      default:
        [title, detail, tone] = ["Tri en pause", "Un problème matériel a été détecté. Le plateau reste immobile jusqu'à l'intervention d'un responsable.", "danger"];
    }
  }

  return (
    <main className="kiosk">
      <header className="kiosk-head">
        <Logo />
        {config?.mode === "simulation" && <span className="badge">Simulation</span>}
      </header>
      <div className="kiosk-twin">{sys && config && <Twin sys={sys} config={config} />}</div>
      <section className={`kiosk-message ${tone}`} aria-live="polite" style={cat ? ({ "--c": cat.color } as React.CSSProperties) : undefined}>
        <h1 key={title}>{title}</h1>
        <p>{detail}</p>
      </section>
    </main>
  );
}
