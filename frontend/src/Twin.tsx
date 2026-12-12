import { Cylinder, Leaf, type LucideIcon, Milk, Package } from "lucide-react";
import {
  binVars, type Category, CATEGORY, type Config, displayPose, dropDirection, isCategory, moveNote, ORDER,
  type SystemState, tiltRatio,
} from "./model";

/** Icon printed on each bin, as on the machine concept. */
export const BIN_ICON: Record<Category, LucideIcon> = { plastic: Milk, paper_cardboard: Package, metal: Cylinder, other: Leaf };

const R_BODY = 194;
const R_RIM = 178;
const R_OUT = 164; // bin outer edge
const R_IN = 80; // bin inner edge
const HUB = 72; // central well: the camera sees this
const LABEL_R = 122;
const GAP = 7; // half the width of the divider between two bins
const WITH_WASTE = new Set(["OBJECT_DETECTED", "ANALYZING", "CLASSIFIED", "ROTATING", "TILTING"]);
const rad = (deg: number) => (deg * Math.PI) / 180;
const pt = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;

/** Quarter ring centred on a drop direction. The edges are offset by GAP, not by an angle, so the
 *  divider keeps one width from the hub to the rim, like the machine concept. */
function sector(dir: number) {
  const a0 = rad(dir - 45), a1 = rad(dir + 45);
  const o = (r: number) => Math.asin(GAP / r);
  return `M${pt(R_IN, a0 + o(R_IN))} L${pt(R_OUT, a0 + o(R_OUT))} A${R_OUT} ${R_OUT} 0 0 1 ${pt(R_OUT, a1 - o(R_OUT))}`
    + ` L${pt(R_IN, a1 - o(R_IN))} A${R_IN} ${R_IN} 0 0 0 ${pt(R_IN, a0 + o(R_IN))}Z`;
}

/** Top view of the machine, drawn after the "Benne IA" concept: four bins around a central well, the socle
 *  that turns toward the target bin then tilts, the live camera image in the well. */
export function Twin({ sys, config, live = false }: { sys: SystemState; config: Config; live?: boolean }) {
  const home = config.home;
  const pose = displayPose(sys, home);
  const t = tiltRatio(pose, home);
  const active = isCategory(sys.category) && sys.state !== "IDLE" ? sys.category : null;
  const dropDir = active ? dropDirection(config.bins[active], home) : null;
  const dropping = sys.state === "TILTING" && dropDir !== null;
  const scanning = sys.state === "ANALYZING" || sys.state === "OBJECT_DETECTED";
  const note = moveNote(sys, home);
  const label = `Socle orienté à ${Math.round(pose.rotation)}°, inclinaison ${Math.round(pose.tilt)}°`
    + (active ? `, cible : bac ${CATEGORY[active].short}` : "");

  return (
    <svg viewBox="-200 -200 400 436" className={`twin is-${sys.state.toLowerCase()}${active ? " has-target" : ""}`} role="img" aria-label={label}>
      <circle r={R_BODY} className="twin-body" />
      <circle r={R_RIM} className="twin-rim" />
      {ORDER.map((c) => {
        const dir = dropDirection(config.bins[c], home);
        const [x, y] = [Math.cos(rad(dir)) * LABEL_R, Math.sin(rad(dir)) * LABEL_R];
        const Icon = BIN_ICON[c];
        return (
          <g key={c} className={c === active ? "bin is-target" : "bin"} style={binVars(c)}>
            <title>{`Bac ${CATEGORY[c].bin} · ${CATEGORY[c].label} : rotation ${config.bins[c].rotation}°, inclinaison ${config.bins[c].tilt}°`}</title>
            <path d={sector(dir)} className="bin-shape" />
            <Icon x={x - 14} y={y - 30} size={28} strokeWidth={1.75} className="bin-icon" aria-hidden />
            <text x={x} y={y + 16}>{CATEGORY[c].short.toUpperCase()}</text>
          </g>
        );
      })}
      <circle r={HUB} className="twin-hub" />
      {live && (
        // Fixed like the real camera; the socle outline turns and tilts over it.
        <foreignObject x={-HUB} y={-HUB} width={2 * HUB} height={2 * HUB} className="twin-feed">
          <img src="/api/camera.mjpg" alt="Socle vu par la caméra, en direct" />
        </foreignObject>
      )}
      {live && (
        <g className="twin-live" transform={`translate(0 ${-HUB + 16})`} aria-hidden>
          <rect x={-26} y={-9} width={52} height={18} rx={9} />
          <circle cx={-15} r={3.5} />
          <text x={4} dy="0.35em">Direct</text>
        </g>
      )}
      <g className="plate-rotation" style={{ transform: `rotate(${pose.rotation}deg)` }}>
        <g className="plate-tilt" style={{ transform: `translateX(${t * 14}px) scaleX(${1 - 0.3 * Math.abs(t)})` }}>
          <rect x={-38} y={-38} width={76} height={76} rx={14} className={live ? "plate is-live" : "plate"} />
        </g>
        <line y1={-46} y2={46} className="hinge" />
        <circle cy={-46} r={4.5} className="pivot" />
        <circle cy={46} r={4.5} className="pivot" />
      </g>
      {scanning && (
        <g className="twin-scan" aria-hidden>
          {[0, 90, 180, 270].map((a) => <path key={a} transform={`rotate(${a})`} d="M-54 -34 V-54 H-34" />)}
          <line x1={-48} x2={48} className="sweep" />
        </g>
      )}
      {WITH_WASTE.has(sys.state) && (
        <circle
          r={13}
          className="waste"
          style={{
            fill: active ? CATEGORY[active].color : "var(--surface)",
            ...(dropping && {
              transform: `translate(${Math.cos(rad(dropDir)) * LABEL_R}px, ${Math.sin(rad(dropDir)) * LABEL_R}px) scale(0.4)`,
              opacity: 0,
            }),
          }}
        />
      )}
      {!live && (
        <g className="camera" aria-hidden>
          <circle r={8} />
          <circle r={3} />
        </g>
      )}
      {note && (
        // The svg aria-label already gives the pose.
        <text className="twin-note" y={224} key={note} aria-hidden>{note}</text>
      )}
    </svg>
  );
}
