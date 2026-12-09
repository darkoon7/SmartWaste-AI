import { Recycle } from "lucide-react";

/** One pose per kiosk screen, after the user's flyer. */
export type Mood = "wave" | "point" | "think" | "thumbs" | "watch" | "cheer" | "puzzled" | "concern" | "eureka" | "bye";

// Arm angles in degrees, [left, right], 0 = hanging down, clockwise positive (SVG).
const ARMS: Record<Mood, [number, number]> = {
  wave: [20, -128], point: [20, -95], think: [20, 134], thumbs: [20, -118],
  watch: [15, -15], cheer: [125, -125], puzzled: [15, -158], concern: [8, -8], eureka: [20, -172], bye: [20, -128],
};
const HAPPY = new Set<Mood>(["wave", "point", "thumbs", "cheer", "eureka", "bye"]);

function Arm({ side, angle, thumb }: { side: "l" | "r"; angle: number; thumb?: boolean }) {
  return (
    <g transform={`translate(${side === "l" ? 64 : 136} 152)`}>
      <g className={`m-arm m-arm-${side}`} style={{ "--a": `${angle}deg` } as React.CSSProperties}>
        <rect x={-9} y={0} width={18} height={50} rx={9} className="m-shell" />
        <circle cy={54} r={11} className="m-green" />
        {thumb && <rect x={5} y={40} width={9} height={17} rx={4.5} className="m-green" />}
      </g>
    </g>
  );
}

/** The flyer's mascot, drawn in SVG so it stays sharp and can move. Decorative: the heading says it all.
 *  shortcut: a vector redraw of the flyer art; swap for the user's own animations when they send them. */
export function Mascot({ mood }: { mood: Mood }) {
  const [left, right] = ARMS[mood];
  const happy = HAPPY.has(mood);
  return (
    <svg viewBox="0 -12 200 244" className={`mascot mood-${mood}`} aria-hidden>
      <ellipse cx={100} cy={226} rx={50} ry={6} className="m-shadow" />
      <g className="m-bob">
        <ellipse cx={80} cy={212} rx={15} ry={8} className="m-green" />
        <ellipse cx={120} cy={212} rx={15} ry={8} className="m-green" />
        <rect x={58} y={132} width={84} height={80} rx={34} className="m-shell" />
        <Recycle x={78} y={150} size={44} strokeWidth={2.4} className="m-logo" />
        <g className="m-head">
          <g className="m-sprout">
            <path d="M100 28C100 20 101 15 100 8" className="m-stem" />
            <path d="M100 12C89 12 81 6 79-4 90-4 98 2 100 12Z" className="m-green" />
            <path d="M100 10C110 7 117 0 120-10 109-9 101-2 100 10Z" className="m-leaf-2" />
          </g>
          <circle cx={30} cy={84} r={17} className="m-green" />
          <circle cx={170} cy={84} r={17} className="m-green" />
          <rect x={30} y={26} width={140} height={112} rx={54} className="m-shell" />
          <rect x={46} y={44} width={108} height={78} rx={38} className="m-visor" />
          <g className="m-eyes">
            {happy ? (
              <>
                <path d="M70 86q11-13 22 0" className="m-arc" />
                <path d="M108 86q11-13 22 0" className="m-arc" />
              </>
            ) : (
              <>
                <ellipse cx={81} cy={82} rx={8.5} ry={10.5} className="m-eye" />
                <ellipse cx={119} cy={82} rx={8.5} ry={10.5} className="m-eye" />
              </>
            )}
          </g>
          {happy ? <path d="M87 99q13 17 26 0Z" className="m-mouth" />
            : mood === "concern" || mood === "puzzled" ? <path d="M91 105q9-5 18 0" className="m-arc" />
            : <ellipse cx={100} cy={104} rx={5} ry={4} className="m-mouth" />}
        </g>
        <Arm side="l" angle={left} />
        <Arm side="r" angle={right} thumb={mood === "thumbs"} />
      </g>
      {mood === "think" && (
        // Thought dots rising beside the head.
        <g className="m-thought">
          <circle cx={168} cy={30} r={5} /><circle cx={180} cy={14} r={7} /><circle cx={190} cy={-4} r={9} />
        </g>
      )}
      {mood === "eureka" && (
        // The idea: a lit bulb pops above the head.
        <g className="m-bulb" transform="translate(170 6)">
          <g className="m-rays">{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <path key={a} d="M0-22v-8" transform={`rotate(${a})`} />)}</g>
          <path d="M0-16a12 12 0 0 1 7 21.7V9H-7V5.7A12 12 0 0 1 0-16Z" className="m-bulb-glass" />
          <rect x={-6} y={10} width={12} height={5} rx={2} className="m-bulb-base" />
        </g>
      )}
    </svg>
  );
}
