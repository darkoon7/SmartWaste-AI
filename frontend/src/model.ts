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
export type Screen =
  | "welcome" | "analyzing" | "result" | "rotating" | "tilting" | "done" | "uncertain" | "error" | "maintenance";

export const ORDER: Category[] = ["plastic", "paper_cardboard", "metal", "other"];

// Colours follow the French household bin convention: yellow packaging, blue paper.
export const CATEGORY: Record<Category, { label: string; bin: number; color: string }> = {
  plastic: { label: "Plastique", bin: 1, color: "var(--bin-plastic)" },
  paper_cardboard: { label: "Papier et carton", bin: 2, color: "var(--bin-paper)" },
  metal: { label: "Métal", bin: 3, color: "var(--bin-metal)" },
  other: { label: "Autres déchets", bin: 4, color: "var(--bin-other)" },
};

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

export const screenFor = (state: string): Screen => SCREENS[state] ?? "error";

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

/** Tilt as -1..1 relative to home (negative drops toward the west side of the plate). */
export const tiltRatio = (p: Pose, home: Pose) => Math.max(-1, Math.min(1, (p.tilt - home.tilt) / 45));
