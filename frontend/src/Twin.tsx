import {
  CATEGORY, type Config, displayPose, dropDirection, isCategory, moveNote, ORDER, type SystemState, tiltRatio,
} from "./model";

const BIN_RADIUS = 150;
const FEED_R = 120; // bins start at 150 - 24 = 126
const WITH_WASTE = new Set(["OBJECT_DETECTED", "ANALYZING", "CLASSIFIED", "ROTATING", "TILTING"]);
const rad = (deg: number) => (deg * Math.PI) / 180;
const TICKS = Array.from({ length: 72 }, (_, i) => i * 5); // protractor ring, a long tick every 30°

/** Top view of the machine: four fixed bins, the rotating and tilting plate, the camera above it. */
export function Twin({ sys, config, live = false }: { sys: SystemState; config: Config; live?: boolean }) {
  const home = config.home;
  const pose = displayPose(sys, home);
  const t = tiltRatio(pose, home);
  const active = isCategory(sys.category) && sys.state !== "IDLE" ? sys.category : null;
  const dropDir = active ? dropDirection(config.bins[active], home) : null;
  const dropping = sys.state === "TILTING" && dropDir !== null;
  const note = moveNote(sys, home);
  const label = active
    ? `Plateau orienté à ${Math.round(pose.rotation)}°, inclinaison ${Math.round(pose.tilt)}°, cible bac ${CATEGORY[active].bin}`
    : `Plateau à ${Math.round(pose.rotation)}°, inclinaison ${Math.round(pose.tilt)}°`;

  return (
    <svg viewBox="-200 -200 400 400" className={`twin is-${sys.state.toLowerCase()}${active ? " has-target" : ""}`} role="img" aria-label={label}>
      <defs>
        {/* Blueprint: fine 10-unit grid, 50-unit major lines, fading out past the floor. */}
        <pattern id="bp-minor" x={-200} y={-200} width={10} height={10} patternUnits="userSpaceOnUse">
          <path d="M10 0H0V10" className="bp-minor" />
        </pattern>
        <pattern id="bp-major" x={-200} y={-200} width={50} height={50} patternUnits="userSpaceOnUse">
          <path d="M50 0H0V50" className="bp-major" />
        </pattern>
        <radialGradient id="bp-fade">
          <stop offset="0.6" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </radialGradient>
        <mask id="bp-mask"><rect x={-200} y={-200} width={400} height={400} fill="url(#bp-fade)" /></mask>
      </defs>
      <g mask="url(#bp-mask)" className="twin-grid">
        <rect x={-200} y={-200} width={400} height={400} fill="url(#bp-minor)" />
        <rect x={-200} y={-200} width={400} height={400} fill="url(#bp-major)" />
      </g>
      <circle r={192} className="twin-floor" />
      <g className="twin-ticks" aria-hidden>
        {TICKS.map((a) => (
          <line key={a} transform={`rotate(${a})`} x1={a % 30 ? 186 : 180} x2={192} className={a % 30 ? undefined : "major"} />
        ))}
      </g>
      {ORDER.map((c) => {
        const dir = dropDirection(config.bins[c], home);
        return (
          <g key={c} className={c === active ? "bin is-target" : "bin"} style={{ "--c": CATEGORY[c].color } as React.CSSProperties}>
            <rect transform={`rotate(${dir}) translate(${BIN_RADIUS} 0)`} x={-24} y={-54} width={48} height={108} rx={12} />
            <text x={Math.cos(rad(dir)) * BIN_RADIUS} y={Math.sin(rad(dir)) * BIN_RADIUS} dy="0.36em">
              {CATEGORY[c].bin}
            </text>
          </g>
        );
      })}
      {!live && <circle r={84} className="twin-fov" />}
      {live && (
        // Fixed like the real camera, filling the space between the bins; the plate outline turns and tilts over it.
        <foreignObject x={-FEED_R} y={-FEED_R} width={2 * FEED_R} height={2 * FEED_R} className="twin-feed">
          <img src="/api/camera.mjpg" alt="Plateau vu par la caméra, en direct" />
        </foreignObject>
      )}
      {live && <circle r={FEED_R} className="twin-feed-ring" />}
      {live && (
        <g className="twin-live" transform={`translate(0 ${-FEED_R + 22})`} aria-hidden>
          <rect x={-30} y={-11} width={60} height={22} rx={11} />
          <circle cx={-17} r={4} />
          <text x={5} dy="0.35em">Direct</text>
        </g>
      )}
      <g className="plate-rotation" style={{ transform: `rotate(${pose.rotation}deg)` }}>
        <g className="plate-tilt" style={{ transform: `translateX(${t * 16}px) scaleX(${1 - 0.32 * Math.abs(t)})` }}>
          <rect x={-62} y={-62} width={124} height={124} rx={20} className={live ? "plate is-live" : "plate"} />
        </g>
        <line y1={-74} y2={74} className="hinge" />
      </g>
      {WITH_WASTE.has(sys.state) && (
        <circle
          r={15}
          className="waste"
          style={{
            fill: active ? CATEGORY[active].color : "var(--text)",
            ...(dropping && {
              transform: `translate(${Math.cos(rad(dropDir)) * BIN_RADIUS}px, ${Math.sin(rad(dropDir)) * BIN_RADIUS}px) scale(0.4)`,
              opacity: 0,
            }),
          }}
        />
      )}
      {note && (
        // Technical callout from the plate corner, between bins 3 and 2. The svg aria-label already gives the pose.
        <g className="twin-note" key={note} aria-hidden>
          <path d="M44 -44 L96 -96 H196" />
          <text x={196} y={-104}>{note}</text>
        </g>
      )}
      <g className="camera">
        <circle r={10} />
        <circle r={3.5} />
      </g>
    </svg>
  );
}
