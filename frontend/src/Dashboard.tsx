import {
  Activity, Box, Camera, Cpu, Download, FlaskConical, History, Monitor, MonitorSmartphone, Moon, OctagonAlert,
  RotateCcw, Server, Sun, TriangleAlert, Unplug, Video, Cog, Inbox,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, post, useCamera, useConfig, useSystem } from "./api";
import { CameraView } from "./CameraView";
import { Logo } from "./Logo";
import {
  alertsFor, binVars, CATEGORY, type CameraInfo, type Category, isCategory, isLive, ORDER, processStep, recyclableSorted, sortRate, STEPS,
  type Stats, type SystemState,
} from "./model";
import { type ThemePref, useTheme } from "./theme";
import { Twin } from "./Twin";
import { Badge, Button, Card, Message, Skeleton, type Tone } from "./ui";

type Event = {
  id: string; ts: string; mode: string; predicted: string | null; final: string | null; confidence: number | null;
  status: string; duration_ms: number | null; inference_ms: number | null; error: string | null;
};
type ModeFilter = "" | "simulation" | "hardware";

const RECORDED = new Set(["COMPLETED", "UNCERTAIN", "ERROR"]); // states set right after an event is stored
export const STATE_LABEL: Record<string, string> = {
  IDLE: "En attente", OBJECT_DETECTED: "Objet détecté", ANALYZING: "Analyse", CLASSIFIED: "Classé",
  UNCERTAIN: "Incertain", ROTATING: "Rotation", TILTING: "Inclinaison", RETURNING: "Retour",
  COMPLETED: "Terminé", ERROR: "Erreur", MAINTENANCE: "Maintenance",
};
const STATUS: Record<string, [string, Tone]> = {
  sorted: ["Trié", "ok"], uncertain: ["Incertain", "warn"], error: ["Erreur", "danger"],
};
const CONTRADICTORY = [["plastic", 0.9], ["metal", 0.88], ["plastic", 0.71], ["metal", 0.9], ["other", 0.8]];
const THEMES: ThemePref[] = ["system", "light", "dark"];
const THEME_UI = { system: [Monitor, "système"], light: [Sun, "clair"], dark: [Moon, "sombre"] } as const;

const fmtPct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)} %`);
const fmtSec = (ms: number | null | undefined) =>
  ms == null ? "–" : ms < 100 ? "< 0,1 s" : `${(ms / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s`;
const catLabel = (c: string | null) => (isCategory(c) ? CATEGORY[c].label : c === "unknown" ? "Inconnu" : "–");

export function Dashboard() {
  const { sys, online } = useSystem();
  const config = useConfig(online);
  const [theme, setTheme] = useTheme();
  const [mode, setMode] = useState<ModeFilter>("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const camera = useCamera(online);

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
    setNotice(null);
    p.then(() => done && setNotice({ tone: "ok", text: done }),
      (e: Error) => setNotice({ tone: "danger", text: `Action refusée : ${e.message}` }));
  };
  const reset = () => act(post("/api/reset"), "Système réarmé.");

  const idle = sys?.state === "IDLE";
  const alerts = alertsFor(online, sys, camera);
  const nextTheme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  const [ThemeIcon, themeName] = THEME_UI[theme];

  return (
    <div className="app">
      <header className="topbar">
        <Logo />
        <span className="topbar-title">Supervision</span>
        <div className="topbar-end">
          {config && (config.mode === "simulation"
            ? <Badge tone="info">Mode simulation</Badge>
            : <Badge tone="ok">Mode matériel</Badge>)}
          <Badge tone={online ? "ok" : "danger"} dot>
            {online ? `Connecté, ${(STATE_LABEL[sys?.state ?? ""] ?? sys?.state ?? "…").toLowerCase()}` : "Hors ligne"}
          </Badge>
          <button className="icon-btn" onClick={() => setTheme(nextTheme)}
            aria-label={`Thème ${themeName}. Passer au thème ${THEME_UI[nextTheme][1]}`} title={`Thème ${themeName}`}>
            <ThemeIcon aria-hidden size={18} />
          </button>
          <a className="btn btn-secondary" href="#/machine" aria-label="Vue machine en 3D">
            <Box aria-hidden size={16} /><span>Vue machine</span>
          </a>
          <a className="btn btn-secondary" href="#/kiosk" aria-label="Écran de la borne">
            <MonitorSmartphone aria-hidden size={16} /><span>Écran de la borne</span>
          </a>
        </div>
      </header>

      <main className="page">
        {alerts.length > 0 && (
          <ul className="alerts" aria-label="Alertes">
            {alerts.map((a) => (
              <li key={a.title} className={`alert tone-${a.tone}`} role="alert">
                {a.tone === "danger" ? <OctagonAlert aria-hidden size={18} /> : <TriangleAlert aria-hidden size={18} />}
                <div><strong>{a.title}</strong><span>{a.detail}</span></div>
                {a.title === "Tri bloqué" && <Button variant="primary" icon={RotateCcw} onClick={reset}>Réarmer</Button>}
              </li>
            ))}
          </ul>
        )}

        <Health online={online} camera={camera} config={config} />

        <div className="live-grid">
          <Card title="Caméra" icon={Video} className="span-camera" actions={camera?.enabled && camera.connected && (
            <Button variant="ghost" icon={Camera} disabled={!idle}
              onClick={() => act(post("/api/camera/calibrate"), "Fond du plateau vide enregistré.")}>
              Enregistrer le plateau vide
            </Button>
          )}>
            <CameraView camera={camera} sys={sys} />
            <p className="footnote">
              Le cadre montre la zone où l'image diffère du plateau vide (OpenCV). Le modèle YOLO classe l'image
              entière : il ne localise pas l'objet.
            </p>
          </Card>

          <Card title="Mécanisme de tri" icon={Cog} className="span-twin">
            {sys && <Steps state={sys.state} />}
            {sys && config ? <Twin sys={sys} config={config} live={isLive(camera)} /> : <Skeleton height="18rem" />}
            {sys && <Readout sys={sys} />}
            <Recent events={events} />
            <p className="footnote">
              {config?.mode === "simulation"
                ? "Servos non connectés : le jumeau suit les positions calculées par le simulateur."
                : "Positions commandées et acquittées. Les servos ne renvoient pas leur position mesurée."}
            </p>
            {config?.mode === "simulation" && <SimTools idle={idle} sys={sys} act={act} reset={reset} />}
            {notice && <p className={`notice tone-${notice.tone}`} role="status">{notice.text}</p>}
          </Card>
        </div>

        <Card title="Activité" icon={Activity} actions={
          <div className="segmented" role="group" aria-label="Filtrer par mode">
            {([["", "Tout"], ["simulation", "Simulation"], ["hardware", "Matériel"]] as const).map(([v, l]) => (
              <button key={v} aria-pressed={mode === v} onClick={() => setMode(v)}>{l}</button>
            ))}
          </div>
        }>
          <Figures stats={stats} />
          <div className="charts">
            <BinBars stats={stats} />
            <Hours events={events} />
          </div>
        </Card>

        <Card title="Historique des détections" icon={History} actions={
          <a className="btn btn-ghost" href={`/api/events.csv${mode ? `?mode=${mode}` : ""}`} download>
            <Download aria-hidden size={16} />Exporter en CSV
          </a>
        }>
          <EventTable events={events} />
        </Card>
      </main>
    </div>
  );
}

export function Steps({ state }: { state: string }) {
  const { step, tone } = processStep(state);
  return (
    <ol className={`steps ${tone ? `tone-${tone}` : ""}`} aria-label="Étapes du tri">
      {STEPS.map((s, i) => (
        <li key={s} className={i < step ? "is-done" : i === step ? "is-current" : ""} aria-current={i === step ? "step" : undefined}>
          {s}
        </li>
      ))}
    </ol>
  );
}

function Readout({ sys }: { sys: SystemState }) {
  return (
    <dl className="readout">
      <div><dt>État</dt><dd>{STATE_LABEL[sys.state] ?? sys.state}</dd></div>
      <div><dt>Rotation</dt><dd>{Math.round(sys.position.rotation)}°</dd></div>
      <div><dt>Inclinaison</dt><dd>{Math.round(sys.position.tilt)}°</dd></div>
      <div><dt>Dernière décision</dt><dd>{catLabel(sys.category ?? null)}{sys.confidence != null && `, ${fmtPct(sys.confidence)}`}</dd></div>
    </dl>
  );
}

export function SimTools({ idle, sys, act, reset }: {
  idle: boolean; sys: SystemState | null; act: (p: Promise<unknown>, done?: string) => void; reset: () => void;
}) {
  return (
    <details className="sim">
      <summary><FlaskConical aria-hidden size={16} />Outils de simulation</summary>
      <p className="footnote">Déposer un déchet virtuel. Désactivé pendant un cycle.</p>
      <div className="actions">
        {ORDER.map((c: Category) => (
          <Button key={c} disabled={!idle} className="btn-cat" style={binVars(c)}
            onClick={() => act(post("/api/simulate/drop", { category: c, confidence: 0.92 }))}>
            <span className="swatch" aria-hidden />{CATEGORY[c].label}
          </Button>
        ))}
        <Button disabled={!idle} onClick={() => act(post("/api/simulate/drop", { category: "plastic", confidence: 0.35 }))}>
          Prédiction peu sûre
        </Button>
        <Button disabled={!idle} onClick={() => act(post("/api/simulate/drop", { frames: CONTRADICTORY }))}>
          Prédictions contradictoires
        </Button>
      </div>
      <p className="footnote">Pannes injectées au prochain mouvement.</p>
      <div className="actions">
        <Button onClick={() => act(post("/api/simulate/fault", { fault: "nack" }), "Prochain mouvement : moteur bloqué.")}>
          Bloquer le moteur
        </Button>
        <Button onClick={() => act(post("/api/simulate/fault", { fault: "timeout" }), "Prochain mouvement : sans réponse.")}>
          Couper la communication
        </Button>
        <Button variant="primary" icon={RotateCcw} disabled={sys?.state !== "ERROR"} onClick={reset}>Réarmer</Button>
      </div>
    </details>
  );
}

function Health({ online, camera, config }: {
  online: boolean; camera: CameraInfo | null; config: ReturnType<typeof useConfig>;
}) {
  const cam: [string, Tone, string] = !camera?.enabled
    ? ["Non configurée", "neutral", "Aucune source vidéo"]
    : camera.connected
      ? ["Connectée", "ok", `${camera.fps ? camera.fps.toLocaleString("fr-FR") : "–"} img/s`]
      : ["Déconnectée", "danger", "Reconnexion toutes les 2 s"];
  const tiles: [typeof Server, string, string, Tone, string][] = [
    [Server, "Serveur", online ? "En ligne" : "Hors ligne", online ? "ok" : "danger", "WebSocket temps réel"],
    [Video, "ESP32-CAM", ...cam],
    [Cpu, "Modèle IA", camera?.model_version ?? "Non chargé", camera?.model_version ? "ok" : "neutral",
      config ? `Seuil ${fmtPct(config.confidence_threshold)}, ${config.min_agreeing_frames} images concordantes` : "–"],
    [Unplug, "Servos", config?.mode === "hardware" ? "Matériel" : "Non connectés",
      config?.mode === "hardware" ? "ok" : "info", config?.mode === "hardware" ? "Commandes acquittées" : "Mouvements simulés"],
  ];
  return (
    <ul className="health" aria-label="État du matériel">
      {tiles.map(([Icon, name, value, tone, detail]) => (
        <li key={name}>
          <Icon aria-hidden size={18} />
          <div>
            <span className="health-name">{name}</span>
            <Badge tone={tone} dot>{value}</Badge>
            <span className="health-detail">{detail}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

const SPLIT: [string, string, Tone][] = [["sorted", "Triés", "ok"], ["uncertain", "Incertains", "warn"], ["error", "Erreurs", "danger"]];

function Figures({ stats }: { stats: Stats | null }) {
  const total = stats?.total ?? 0;
  const sorted = stats?.by_status.sorted ?? 0;
  const recyclable = recyclableSorted(stats);
  const kpis: [string, string, string?][] = [
    ["Orientés vers le recyclage", stats ? String(recyclable) : "–", sorted ? `${fmtPct(recyclable / sorted)} des tris, bacs 1 à 3` : undefined],
    ["Confiance moyenne", fmtPct(stats?.avg_confidence)],
    ["Durée d'un cycle", fmtSec(stats?.avg_duration_ms)],
  ];
  const share = (n: number) => (total ? n / total : null);
  return (
    <>
      <div className="figures">
        <div className="lead">
          <span className="lead-label">Déchets traités</span>
          <strong className="lead-value num">{stats ? total : "–"}</strong>
          <div className="split" aria-hidden>
            {SPLIT.map(([k, , tone]) => {
              const n = stats?.by_status[k] ?? 0;
              return n > 0 && <span key={k} className={`tone-${tone}`} style={{ flexGrow: n }} />;
            })}
          </div>
          <dl className="split-legend">
            {SPLIT.map(([k, label, tone]) => {
              const n = stats?.by_status[k] ?? 0;
              return (
                <div key={k} className={`tone-${tone}`}>
                  <dt><i aria-hidden />{label}</dt>
                  <dd><span className="num">{stats ? n : "–"}</span> <span className="muted num">{fmtPct(share(n))}</span></dd>
                </div>
              );
            })}
          </dl>
        </div>
        <dl className="kpis">
          {kpis.map(([label, value, hint]) => (
            <div key={label}><dt>{label}</dt><dd className="num">{value}</dd>{hint && <span>{hint}</span>}</div>
          ))}
        </dl>
      </div>
      <p className="footnote">
        Calculé à partir des cycles enregistrés. Un dépôt incertain laisse le plateau immobile. Aucune masse ni émission
        de CO₂ n'est affichée : la poubelle ne pèse pas les déchets.
      </p>
    </>
  );
}

/** The last twelve deposits, newest first: bin number when sorted, ? when uncertain, ! on error. */
function Recent({ events }: { events: Event[] | null }) {
  const last = (events ?? []).slice(0, 12);
  if (last.length === 0) return null;
  return (
    <div className="recent">
      <span className="recent-label">Derniers dépôts</span>
      <ol aria-label="Derniers dépôts, du plus récent au plus ancien">
        {last.map((e) => {
          const cat = e.status === "sorted" && isCategory(e.final) ? e.final : null;
          const [status] = STATUS[e.status] ?? [e.status];
          const text = `${new Date(e.ts).toLocaleTimeString("fr-FR")}, ${catLabel(e.final)}, ${status.toLowerCase()}`;
          return (
            <li key={e.id} title={text} className={cat ? "is-sorted" : `is-${e.status}`}
              style={cat ? binVars(cat) : undefined}>
              <span aria-hidden>{cat ? CATEGORY[cat].bin : e.status === "error" ? "!" : "?"}</span>
              <span className="sr-only">{text}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function BinBars({ stats }: { stats: Stats | null }) {
  const max = Math.max(1, ...ORDER.map((c) => stats?.sorted_by_bin[c] ?? 0));
  return (
    <figure className="chart">
      <figcaption>Répartition par bac</figcaption>
      <ul className="bars">
        {ORDER.map((c) => {
          const n = stats?.sorted_by_bin[c] ?? 0;
          return (
            <li key={c} style={binVars(c)}>
              <span className="bar-label"><b>{CATEGORY[c].bin}</b>{CATEGORY[c].label}</span>
              <span className="bar"><span style={{ transform: `scaleX(${n / max})` }} /></span>
              <span className="num">{n}</span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

function Hours({ events }: { events: Event[] | null }) {
  const hours = activityByHour(events ?? []);
  const max = Math.max(1, ...hours);
  const total = hours.reduce((a, b) => a + b, 0);
  return (
    <figure className="chart">
      <figcaption>Cycles par heure, dernières 24 h <span className="num">{total}</span></figcaption>
      <svg className="hours" viewBox="0 0 240 64" preserveAspectRatio="none" role="img"
        aria-label={`${total} cycles sur les dernières 24 heures`}>
        <line x1={0} x2={240} y1={63.5} y2={63.5} className="axis" />
        {hours.map((n, i) => (
          <rect key={i} x={i * 10 + 1.5} width={7} y={62 - (n / max) * 58} height={(n / max) * 58}>
            <title>{`il y a ${23 - i} h : ${n} cycle${n > 1 ? "s" : ""}`}</title>
          </rect>
        ))}
      </svg>
      <div className="hours-axis" aria-hidden><span>−24 h</span><span>−12 h</span><span>maintenant</span></div>
    </figure>
  );
}

function EventTable({ events }: { events: Event[] | null }) {
  if (events === null) return <Skeleton height="10rem" />;
  if (events.length === 0)
    return <Message icon={Inbox} title="Aucun cycle enregistré">Posez un déchet sous la caméra ou lancez un dépôt simulé.</Message>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Heure</th><th>Décision</th><th className="r">Confiance</th><th>Statut</th>
            <th className="r">Inférence</th><th className="r">Durée</th><th>Mécanisme</th></tr>
        </thead>
        <tbody>
          {events.slice(0, 50).map((e) => {
            const [label, tone] = STATUS[e.status] ?? [e.status, "neutral"];
            const color = isCategory(e.final) ? CATEGORY[e.final].color : "var(--text-3)";
            return (
              <tr key={e.id}>
                <td className="num">{new Date(e.ts).toLocaleTimeString("fr-FR")}</td>
                <td><span className="cat-dot" style={{ background: color }} aria-hidden />{catLabel(e.final)}
                  {e.final === "unknown" && e.predicted && <span className="muted"> (proposé : {catLabel(e.predicted)})</span>}</td>
                <td className="r num">{fmtPct(e.confidence)}</td>
                <td title={e.error ?? undefined}><Badge tone={tone}>{label}</Badge></td>
                <td className="r num">{e.inference_ms == null ? "–" : `${Math.round(e.inference_ms)} ms`}</td>
                <td className="r num">{fmtSec(e.duration_ms)}</td>
                <td>{e.mode === "simulation" ? "Simulé" : "Réel"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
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
