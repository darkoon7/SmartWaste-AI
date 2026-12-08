import { useCallback, useEffect, useState } from "react";
import { api, post, useConfig, useSystem } from "./api";
import { Logo } from "./Logo";
import { Twin } from "./Twin";
import { CATEGORY, type Category, isCategory, ORDER } from "./model";

type Stats = {
  total: number;
  avg_confidence: number | null;
  avg_duration_ms: number | null;
  by_status: Record<string, number>;
  sorted_by_bin: Record<string, number>;
};
type Event = {
  id: string; ts: string; mode: string; predicted: string | null; final: string | null; confidence: number | null;
  status: string; duration_ms: number | null; error: string | null;
};
type ModeFilter = "" | "simulation" | "hardware";
type CameraInfo = { enabled: boolean; connected?: boolean; presence?: string; model_version?: string };

const PRESENCE_LABEL: Record<string, string> = {
  empty: "Plateau vide", settling: "Objet en cours de pose", ready: "Analyse lancée",
  occupied: "Objet déjà analysé, à retirer ou déplacer", camera_offline: "Caméra déconnectée, reconnexion…",
  starting: "Démarrage", warming_up: "Réglage de l'exposition",
};

const RECORDED = new Set(["COMPLETED", "UNCERTAIN", "ERROR"]); // states set right after an event is stored
const STATE_LABEL: Record<string, string> = {
  IDLE: "En attente", OBJECT_DETECTED: "Objet détecté", ANALYZING: "Analyse", CLASSIFIED: "Classé",
  UNCERTAIN: "Incertain", ROTATING: "Rotation", TILTING: "Inclinaison", RETURNING: "Retour",
  COMPLETED: "Terminé", ERROR: "Erreur", MAINTENANCE: "Maintenance",
};
const STATUS_LABEL: Record<string, string> = { sorted: "Trié", uncertain: "Incertain", error: "Erreur" };
const CONTRADICTORY = [["plastic", 0.9], ["metal", 0.88], ["plastic", 0.71], ["metal", 0.9], ["other", 0.8]];

const fmtPct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)} %`);
const fmtSec = (ms: number | null | undefined) => (ms == null ? "–" : `${(ms / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s`);
const catLabel = (c: string | null) => (isCategory(c) ? CATEGORY[c].label : c === "unknown" ? "Inconnu" : "–");

export function Dashboard() {
  const { sys, online } = useSystem();
  const config = useConfig(online);
  const [mode, setMode] = useState<ModeFilter>("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [notice, setNotice] = useState("");
  const [camera, setCamera] = useState<CameraInfo | null>(null);

  useEffect(() => {
    if (!online) return;
    const poll = () => api<CameraInfo>("/api/camera").then(setCamera, () => setCamera(null));
    poll();
    const id = setInterval(poll, 1000);
    return () => clearInterval(id);
  }, [online]);

  const refresh = useCallback(() => {
    const q = mode ? `mode=${mode}` : "";
    api<Stats>(`/api/stats?${q}`).then(setStats, () => {});
    api<Event[]>(`/api/events?limit=1000&${q}`).then(setEvents, () => {});
  }, [mode]);
  useEffect(refresh, [refresh]);
  useEffect(() => {
    if (sys && RECORDED.has(sys.state)) refresh();
  }, [sys?.state, sys?.cycle_id, refresh]);

  const act = (p: Promise<unknown>, done?: string) => {
    setNotice("");
    p.then(() => done && setNotice(done), (e: Error) => setNotice(`Action refusée : ${e.message}`));
  };

  const idle = sys?.state === "IDLE";
  const sorted = stats?.by_status.sorted ?? 0;
  const maxBin = Math.max(1, ...ORDER.map((c) => stats?.sorted_by_bin[c] ?? 0));
  const hours = activityByHour(events);
  const maxHour = Math.max(1, ...hours);

  return (
    <div className="dash">
      <header className="dash-head">
        <Logo />
        {config && <span className="badge">{config.mode === "simulation" ? "Simulation" : "Matériel"}</span>}
        <span className={online ? "link-state on" : "link-state"}>
          {online ? `Système connecté, ${STATE_LABEL[sys?.state ?? ""] ?? sys?.state ?? "…"}` : "Système déconnecté, reconnexion…"}
        </span>
        <a className="dash-link" href="#/kiosk">Écran utilisateur</a>
      </header>

      <main className="dash-grid">
        <section className="panel twin-panel" aria-label="Jumeau numérique">
          <h2>Jumeau numérique</h2>
          {sys && config ? <Twin sys={sys} config={config} /> : <p className="empty">En attente du système.</p>}
          {sys && (
            <dl className="readout">
              <div><dt>État</dt><dd>{STATE_LABEL[sys.state] ?? sys.state}</dd></div>
              <div><dt>Rotation commandée</dt><dd>{Math.round(sys.position.rotation)}°</dd></div>
              <div><dt>Inclinaison commandée</dt><dd>{Math.round(sys.position.tilt)}°</dd></div>
              <div><dt>Dernière prédiction</dt><dd>{catLabel(sys.category ?? null)} {sys.confidence != null && fmtPct(sys.confidence)}</dd></div>
            </dl>
          )}
          {sys?.error && <p className="alert">{sys.error}</p>}
          <p className="note">Positions commandées et acquittées. Les servos n'ont pas de retour de position mesurée.</p>
        </section>

        <section className="panel" aria-label="Indicateurs">
          <h2>Activité</h2>
          <dl className="figures">
            <div><dt>Déchets traités</dt><dd>{stats?.total ?? "–"}</dd></div>
            <div><dt>Triés</dt><dd>{sorted}</dd></div>
            <div><dt>Incertains</dt><dd>{stats?.by_status.uncertain ?? 0}</dd></div>
            <div><dt>Erreurs</dt><dd>{stats?.by_status.error ?? 0}</dd></div>
            <div><dt>Confiance moyenne</dt><dd>{fmtPct(stats?.avg_confidence)}</dd></div>
            <div><dt>Durée moyenne d'un cycle</dt><dd>{fmtSec(stats?.avg_duration_ms)}</dd></div>
          </dl>

          <h3>Répartition des tris</h3>
          <ul className="bars">
            {ORDER.map((c) => {
              const n = stats?.sorted_by_bin[c] ?? 0;
              return (
                <li key={c} style={{ "--c": CATEGORY[c].color } as React.CSSProperties}>
                  <span><b>{CATEGORY[c].bin}</b>{CATEGORY[c].label}</span>
                  <span className="bar"><span style={{ width: `${(n / maxBin) * 100}%` }} /></span>
                  <span className="num">{n}</span>
                </li>
              );
            })}
          </ul>

          <h3>Cycles par heure, dernières 24 h</h3>
          <svg className="hours" viewBox="0 0 240 60" role="img" aria-label="Nombre de cycles par heure sur les dernières 24 heures">
            {hours.map((n, i) => (
              <rect key={i} x={i * 10 + 1} width={8} y={60 - (n / maxHour) * 56} height={(n / maxHour) * 56 || 0.5}>
                <title>{`il y a ${23 - i} h : ${n} cycle${n > 1 ? "s" : ""}`}</title>
              </rect>
            ))}
          </svg>
        </section>

        <section className="panel" aria-label="Caméra">
          <h2>Caméra</h2>
          {camera?.enabled ? (
            <>
              {camera.connected
                ? <img className="feed" src="/api/camera.mjpg" alt="Flux en direct de la caméra au-dessus du plateau" />
                : <p className="empty">Caméra déconnectée. Reconnexion automatique toutes les 2 s.</p>}
              <dl className="readout">
                <div><dt>Plateau</dt><dd>{PRESENCE_LABEL[camera.presence ?? ""] ?? camera.presence}</dd></div>
                <div><dt>Modèle</dt><dd>{camera.model_version}</dd></div>
              </dl>
              <div className="actions">
                <button disabled={!idle} onClick={() => act(post("/api/camera/calibrate"), "Fond de référence enregistré.")}>
                  Plateau vide : enregistrer le fond
                </button>
              </div>
            </>
          ) : (
            <p className="empty">
              Aucune caméra configurée. Indiquez <code>"camera": "0"</code> (webcam) dans <code>config/settings.json</code>,
              puis redémarrez.
            </p>
          )}
        </section>

        {config?.mode === "simulation" && (
          <section className="panel" aria-label="Simulation">
            <h2>Simulation</h2>
            <p className="note">Déposer un déchet virtuel. Bloqué tant qu'un cycle est en cours.</p>
            <div className="actions">
              {ORDER.map((c: Category) => (
                <button key={c} disabled={!idle} style={{ "--c": CATEGORY[c].color } as React.CSSProperties} className="cat"
                  onClick={() => act(post("/api/simulate/drop", { category: c, confidence: 0.92 }))}>
                  {CATEGORY[c].label}
                </button>
              ))}
              <button disabled={!idle} onClick={() => act(post("/api/simulate/drop", { category: "plastic", confidence: 0.35 }))}>
                Prédiction peu sûre
              </button>
              <button disabled={!idle} onClick={() => act(post("/api/simulate/drop", { frames: CONTRADICTORY }))}>
                Prédictions contradictoires
              </button>
            </div>
            <h3>Pannes</h3>
            <div className="actions">
              <button onClick={() => act(post("/api/simulate/fault", { fault: "nack" }), "Prochain mouvement : moteur bloqué.")}>
                Bloquer le moteur
              </button>
              <button onClick={() => act(post("/api/simulate/fault", { fault: "timeout" }), "Prochain mouvement : sans réponse.")}>
                Couper la communication
              </button>
              <button className="primary" disabled={sys?.state !== "ERROR"} onClick={() => act(post("/api/reset"), "Système réarmé.")}>
                Réarmer le système
              </button>
            </div>
            {notice && <p className="notice" role="status">{notice}</p>}
          </section>
        )}

        <section className="panel events" aria-label="Historique">
          <div className="events-head">
            <h2>Historique</h2>
            <select value={mode} onChange={(e) => setMode(e.target.value as ModeFilter)} aria-label="Filtrer par mode">
              <option value="">Tous les modes</option>
              <option value="simulation">Simulation</option>
              <option value="hardware">Matériel</option>
            </select>
            <a href={`/api/events.csv${mode ? `?mode=${mode}` : ""}`} download>Exporter en CSV</a>
          </div>
          {events.length === 0 ? (
            <p className="empty">Aucun cycle enregistré. Lancez un dépôt simulé pour commencer.</p>
          ) : (
            <table>
              <thead>
                <tr><th>Heure</th><th>Catégorie</th><th>Confiance</th><th>Statut</th><th>Durée</th><th>Mode</th></tr>
              </thead>
              <tbody>
                {events.slice(0, 30).map((e) => (
                  <tr key={e.id} className={`st-${e.status}`}>
                    <td>{new Date(e.ts).toLocaleTimeString("fr-FR")}</td>
                    <td>{catLabel(e.final)}</td>
                    <td>{fmtPct(e.confidence)}</td>
                    <td title={e.error ?? undefined}>{STATUS_LABEL[e.status] ?? e.status}</td>
                    <td>{fmtSec(e.duration_ms)}</td>
                    <td>{e.mode === "simulation" ? "Simulé" : "Réel"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </div>
  );
}

/** Cycles per hour over the last 24 h, oldest first. */
function activityByHour(events: Event[]): number[] {
  const out = Array<number>(24).fill(0);
  const now = Date.now();
  for (const e of events) {
    const h = Math.floor((now - Date.parse(e.ts)) / 3_600_000);
    if (h >= 0 && h < 24) out[23 - h]++;
  }
  return out;
}
