import {
  Activity, ArrowUpRight, Camera, Cpu, Download, FlaskConical, History, OctagonAlert,
  RotateCcw, Server, TriangleAlert, Unplug, Video, Cog, Inbox,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, post, useCamera, useConfig, useSystem } from "./api";
import { BinBars, HourColumns, StatusSplit, VIZ } from "./charts";
import { CameraView } from "./CameraView";
import {
  alertsFor, binVars, CATEGORY, type CameraInfo, type Category, hourlyBuckets, isCategory, isLive, ORDER, processStep, recyclableSorted, STEPS,
  type Stats, type SystemState,
} from "./model";
import { Shell } from "./Shell";
import { Twin } from "./Twin";
import { Badge, Button, Card, CountUp, Message, Skeleton, type Tone } from "./ui";
import { fmtMass, impactOf, SOURCES } from "./impact";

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

const fmtPct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)} %`);
const fmtSec = (ms: number | null | undefined) =>
  ms == null ? "–" : ms < 100 ? "< 0,1 s" : `${(ms / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s`;
const catLabel = (c: string | null) => (isCategory(c) ? CATEGORY[c].label : c === "unknown" ? "Inconnu" : "–");

export function Dashboard() {
  const { sys, online } = useSystem();
  const config = useConfig(online);
  const [mode, setMode] = useState<ModeFilter>("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [real, setReal] = useState<Stats | null>(null); // real mechanism only, whatever the filter: a simulated drop avoids no CO2
  const [events, setEvents] = useState<Event[] | null>(null);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const camera = useCamera(online);

  const refresh = useCallback(() => {
    const q = mode ? `mode=${mode}` : "";
    api<Stats>(`/api/stats?${q}`).then(setStats, () => {});
    api<Stats>("/api/stats?mode=hardware").then(setReal, () => {});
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

  return (
    <Shell title="Supervision" online={online} status={STATE_LABEL[sys?.state ?? ""] ?? sys?.state ?? "…"}
      simulation={config ? config.mode === "simulation" : undefined} actions={
        <div className="segmented" role="group" aria-label="Filtrer les chiffres et l'historique par mode">
          {([["", "Tout"], ["simulation", "Simulation"], ["hardware", "Matériel"]] as const).map(([v, l]) => (
            <button key={v} aria-pressed={mode === v} onClick={() => setMode(v)}>{l}</button>
          ))}
        </div>
      }>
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

        <Hero stats={stats} real={real} state={sys?.state} online={online} simulated={config?.mode === "simulation"} />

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

        <Card title="Activité" icon={Activity}>
          <div className="charts">
            <BinBars stats={stats} />
            <HourColumns buckets={events && hourlyBuckets(events)} />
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
    </Shell>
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

const fmtSecN = (ms: number) => (ms < 100 ? "< 0,1" : (ms / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 }));

/** The live header: what the bin is doing now, how much it processed, and the four figures a visitor asks for. */
function Hero({ stats, real, state, online, simulated }: { stats: Stats | null; real: Stats | null; state?: string; online: boolean; simulated: boolean }) {
  const total = stats?.total ?? 0;
  const sorted = stats?.by_status.sorted ?? 0;
  const recyclable = recyclableSorted(stats);
  const impact = impactOf(real);
  const co2 = fmtMass(impact.co2Grams);
  const share = (n: number) => (total ? n / total : null);
  const busy = online && state && state !== "IDLE";
  return (
    <section className="hero spot" aria-label="Vue d'ensemble">
      <div className="hero-lead">
        <p className={`hero-status${busy ? " is-busy" : ""}${online ? "" : " is-off"}`}>
          <span className="pulse" aria-hidden />
          {online ? (STATE_LABEL[state ?? ""] ?? state ?? "…") : "Hors ligne"}
          {simulated && <span className="hero-mode">simulation</span>}
        </p>
        <span className="lead-label">Déchets traités</span>
        <strong className="lead-value">{stats ? <CountUp value={total} /> : "–"}</strong>
        <StatusSplit stats={stats} parts={SPLIT} />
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
      <ul className="hero-kpis">
        <li className="kpi spot is-accent">
          <span className="kpi-label">CO₂ évité <span className="kpi-tag">estimation, hors simulation</span></span>
          <span className="kpi-value">{real ? <CountUp value={impact.co2Grams} format={(n) => fmtMass(n, co2.unit).value} /> : "–"}<small>{co2.unit}</small></span>
          <a className="kpi-hint kpi-src" href={SOURCES[1].url} target="_blank" rel="noreferrer" title={SOURCES[1].label}>
            Source ADEME 2021 <ArrowUpRight aria-hidden size={14} />
          </a>
        </li>
        <li className="kpi spot">
          <span className="kpi-label">Vers le recyclage</span>
          <span className="kpi-value">{stats ? <CountUp value={recyclable} /> : "–"}</span>
          <span className="kpi-hint">{sorted ? `${fmtPct(recyclable / sorted)} des tris, bacs 1 à 3` : "bacs 1 à 3"}</span>
        </li>
        <li className="kpi spot">
          <span className="kpi-label">Confiance moyenne</span>
          <span className="kpi-value">{stats?.avg_confidence != null ? <CountUp value={stats.avg_confidence * 100} /> : "–"}<small>%</small></span>
          <span className="kpi-hint">Décision sur plusieurs images</span>
        </li>
        <li className="kpi spot">
          <span className="kpi-label">Durée d'un cycle</span>
          <span className="kpi-value">{stats?.avg_duration_ms != null ? <CountUp value={stats.avg_duration_ms} format={fmtSecN} /> : "–"}<small>s</small></span>
          <span className="kpi-hint">De la pose au retour du plateau</span>
        </li>
      </ul>
      <p className="footnote hero-note">
        Comptes mesurés sur les cycles enregistrés. Le CO₂ est une estimation, limitée aux tris du vrai mécanisme
        ({real ? real.by_status.sorted ?? 0 : "–"} à ce jour) : nombre d'objets de plastique et de métal × masse supposée
        (bouteille 15 g, canette 14 g) × facteur ADEME. La poubelle ne pèse pas les déchets.
      </p>
    </section>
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

function EventTable({ events }: { events: Event[] | null }) {
  const seen = useRef<Set<string> | null>(null);
  if (events && !seen.current) seen.current = new Set(events.map((e) => e.id));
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
            const color = isCategory(e.final) ? VIZ[e.final] : "var(--text-3)";
            return (
              <tr key={e.id} className={seen.current?.has(e.id) ? undefined : "is-new"}>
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
