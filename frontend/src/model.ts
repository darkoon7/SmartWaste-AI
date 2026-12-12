// Pure logic shared by the kiosk, dashboard and digital twin. Tested in model.test.ts.

export type Category = "plastic" | "paper_cardboard" | "metal" | "other";
export type Pose = { rotation: number; tilt: number };
export type Config = {
  mode: "simulation" | "hardware";
  home: Pose;
  bins: Record<Category, Pose>;
  confidence_threshold: number;
  min_agreeing_frames: number;
};
export type SystemState = {
  state: string;
  position: Pose;
  cycle_id?: string;
  category?: string | null;
  confidence?: number | null;
  target?: Pose;
  error?: string | null;
};
export type CameraInfo = {
  enabled: boolean; connected?: boolean; presence?: string; model_version?: string; source?: string; fps?: number;
  /** Changed area vs the empty-plate reference (OpenCV), x y w h in 0..1. Not a YOLO box: the model only classifies. */
  region?: [number, number, number, number] | null;
};
export type Stats = {
  total: number;
  avg_confidence: number | null;
  avg_duration_ms: number | null;
  by_status: Record<string, number>;
  sorted_by_bin: Record<string, number>;
};
export type Alert = { tone: "warn" | "danger"; title: string; detail: string };

/** Alerts shown on the dashboard, most severe first. Derived from live state only. */
export function alertsFor(online: boolean, sys: SystemState | null, camera: CameraInfo | null): Alert[] {
  if (!online) return [{ tone: "danger", title: "Serveur injoignable", detail: "Reconnexion automatique toutes les 1,5 s." }];
  const out: Alert[] = [];
  if (sys?.state === "ERROR")
    out.push({ tone: "danger", title: "Tri bloqué", detail: sys.error ?? "Erreur matérielle. Réarmement manuel requis." });
  if (camera?.enabled && !camera.connected)
    out.push({ tone: "warn", title: "Caméra déconnectée", detail: "Aucune nouvelle analyse. Reconnexion automatique toutes les 2 s." });
  if (camera?.presence === "shifted")
    out.push({ tone: "warn", title: "Vue de la caméra changée", detail: "Caméra déplacée ou objectif masqué : aucune analyse. Si le plateau est vide, enregistrez à nouveau le fond." });
  if (camera?.presence === "occupied")
    out.push({ tone: "warn", title: "Objet déjà analysé sur le plateau", detail: "Retirez-le ou déplacez-le pour relancer une analyse." });
  return out;
}

/** Share of recorded cycles that ended sorted; null when nothing was recorded. */
export const sortRate = (s: Stats | null) => (s && s.total ? (s.by_status.sorted ?? 0) / s.total : null);

/** Items sent to a recycling stream (bins 1-3), counted from sorted events. */
export const recyclableSorted = (s: Stats | null) =>
  (["plastic", "paper_cardboard", "metal"] as const).reduce((n, c) => n + (s?.sorted_by_bin[c] ?? 0), 0);

export type Screen =
  | "welcome" | "analyzing" | "result" | "rotating" | "tilting" | "done" | "uncertain" | "error" | "maintenance"
  | "occupied" | "shifted" | "camera";

export const ORDER: Category[] = ["plastic", "paper_cardboard", "metal", "other"];

// Colours follow the "Benne IA" machine concept, so the screen matches the real bins.
// short: name printed on the bin. found: kiosk title once classified.
// examples: what the kiosk shows under each bin, so the public learns the sort before depositing.
export const CATEGORY: Record<Category, {
  label: string; short: string; found: string; bin: number; color: string; ink: string; examples: string;
}> = {
  plastic: { label: "Plastique", short: "Plastique", found: "Plastique reconnu", bin: 1, color: "var(--bin-plastic)",
    ink: "var(--on-plastic)", examples: "Bouteilles, pots, films" },
  paper_cardboard: { label: "Papier et carton", short: "Papier-carton", found: "Papier ou carton reconnu", bin: 2,
    color: "var(--bin-paper)", ink: "var(--on-paper)", examples: "Journaux, cartons, enveloppes" },
  metal: { label: "Métal", short: "Métal", found: "Métal reconnu", bin: 3, color: "var(--bin-metal)",
    ink: "var(--on-metal)", examples: "Canettes, conserves, capsules" },
  other: { label: "Autres déchets", short: "Autres", found: "Autre déchet reconnu", bin: 4, color: "var(--bin-other)",
    ink: "var(--on-other)", examples: "Restes de repas, mouchoirs, vaisselle cassée" },
};

/** CSS variables for an element painted in a bin's colour: --c the colour, --on the text that reads on it. */
export const binVars = (c: Category) => ({ "--c": CATEGORY[c].color, "--on": CATEGORY[c].ink }) as React.CSSProperties;

/** True when the camera delivers fresh frames, so the live feed can be shown. */
export const isLive = (c: CameraInfo | null) => !!c?.enabled && !!c.connected && c.presence !== "camera_offline";

export const isCategory = (c: unknown): c is Category => typeof c === "string" && c in CATEGORY;

const SCREENS: Record<string, Screen> = {
  IDLE: "welcome",
  OBJECT_DETECTED: "analyzing",
  ANALYZING: "analyzing",
  CLASSIFIED: "result",
  ROTATING: "rotating",
  TILTING: "tilting",
  RETURNING: "done",
  COMPLETED: "done",
  UNCERTAIN: "uncertain",
  ERROR: "error",
  MAINTENANCE: "maintenance",
};

/** Kiosk screen. While idle, a camera problem replaces the welcome screen: the public must know why
 *  nothing happens. A running cycle or an error always wins over the camera. */
export function screenFor(state: string, camera?: CameraInfo | null): Screen {
  if (state === "IDLE" && camera?.enabled) {
    if (!isLive(camera)) return "camera";
    if (camera.presence === "shifted") return "shifted";
    if (camera.presence === "occupied") return "occupied";
  }
  return SCREENS[state] ?? "error";
}

/** The sorting sequence as the dashboard shows it. */
export const STEPS = ["Détection", "Analyse", "Rotation", "Dépôt", "Retour"] as const;
const STEP_OF: Record<string, number> = {
  OBJECT_DETECTED: 0, ANALYZING: 1, UNCERTAIN: 1, CLASSIFIED: 2, ROTATING: 2, TILTING: 3, RETURNING: 4, MAINTENANCE: 4,
  COMPLETED: STEPS.length,
};
/** Current step (-1 = none, STEPS.length = all done) and whether it stopped there. ERROR has no step:
 *  the backend does not report which move failed. */
export function processStep(state: string): { step: number; tone?: "warn" | "danger" } {
  if (state === "ERROR") return { step: -1, tone: "danger" };
  return { step: STEP_OF[state] ?? -1, tone: state === "UNCERTAIN" || state === "MAINTENANCE" ? "warn" : undefined };
}

/** Pose to draw: the commanded target while a move is running, otherwise the last acknowledged position. */
export function displayPose(s: SystemState, home: Pose): Pose {
  if (s.target && s.state === "ROTATING") return { rotation: s.target.rotation, tilt: home.tilt };
  if (s.target && s.state === "TILTING") return s.target;
  if (s.state === "RETURNING") return home;
  return s.position;
}

/** Screen direction (degrees clockwise from east) toward which a bin pose drops the waste.
 *  At rotation 0 the hinge runs north-south: tilting below home drops west, above home drops east. */
export function dropDirection(p: Pose, home: Pose): number {
  return (((p.rotation + (p.tilt < home.tilt ? 180 : 0)) % 360) + 360) % 360;
}

/** Annotation drawn on the twin while the plate moves; null when it is still. Angles come from displayPose. */
export function moveNote(s: SystemState, home: Pose): string | null {
  const p = displayPose(s, home);
  if (s.state === "ROTATING") return `Rotation ${Math.round(p.rotation)}°`;
  if (s.state === "TILTING") return `Inclinaison ${Math.round(Math.abs(p.tilt - home.tilt))}°`;
  if (s.state === "RETURNING") return "Retour à l'horizontale";
  return null;
}

/** Moves `from` toward `to` by at most `maxStep`, like a servo at constant speed. */
export const approach = (from: number, to: number, maxStep: number) =>
  Math.abs(to - from) <= maxStep ? to : from + Math.sign(to - from) * maxStep;

/** One animation step of the plate toward `to`, never turning while tilted: level first, then turn, then tilt. */
export function servoStep(cur: Pose, to: Pose, home: Pose, maxStep: number): Pose {
  if (cur.rotation !== to.rotation)
    return cur.tilt !== home.tilt
      ? { ...cur, tilt: approach(cur.tilt, home.tilt, maxStep) }
      : { ...cur, rotation: approach(cur.rotation, to.rotation, maxStep) };
  return { ...cur, tilt: approach(cur.tilt, to.tilt, maxStep) };
}

const HOUR = 3_600_000;
export type HourBucket = { start: number; total: number; sorted: number; uncertain: number; error: number };

/** Recorded cycles per clock hour over the last 24 hours, oldest first. The last bucket is the current,
 *  still running hour. Only events from the `events` table are counted. */
export function hourlyBuckets(events: { ts: string; status: string }[], now = Date.now()): HourBucket[] {
  const top = new Date(now);
  top.setMinutes(0, 0, 0);
  const first = top.getTime() - 23 * HOUR;
  const out = Array.from({ length: 24 }, (_, i) => ({ start: first + i * HOUR, total: 0, sorted: 0, uncertain: 0, error: 0 }));
  for (const e of events) {
    const t = Date.parse(e.ts);
    if (t > now) continue;
    const i = Math.floor((t - first) / HOUR);
    if (i < 0 || i > 23) continue;
    out[i].total++;
    if (e.status === "sorted" || e.status === "uncertain" || e.status === "error") out[i][e.status]++;
  }
  return out;
}

/** Whole-number axis ticks from 0 to a round top that covers `max`, at most about `count` steps. */
export function countTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag);
  const steps = Math.ceil(max / step);
  return Array.from({ length: steps + 1 }, (_, i) => Math.round(i * step));
}

/** Tilt as -1..1 relative to home (negative drops toward the west side of the plate). */
export const tiltRatio = (p: Pose, home: Pose) => Math.max(-1, Math.min(1, (p.tilt - home.tilt) / 45));
