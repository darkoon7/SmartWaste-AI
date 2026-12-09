import { useId } from "react";
import { binVars, type Category, ORDER } from "./model";

// The illustrations of the user's flyer, redrawn in SVG and animated (styles: .fa-* in styles.css). Decorative only:
// the heading next to them carries the message, and none of them shows data.
export type ArtScene = "place" | "analyzing" | "result" | "sorting" | "done";

const LEAVES = [[-98, -44, -55], [94, -70, 40], [104, 36, 110], [-92, 60, -125], [-26, -108, -12], [36, 104, 165]];

/** A waste item, about 60 x 160 around (0, 0). The bottle is the flyer's example before the category is known. */
function Item({ cat, id }: { cat: Category | null; id: string }) {
  if (cat === "metal")
    return (
      <g>
        <ellipse cx={0} cy={56} rx={27} ry={8} fill="#8f989f" />
        <rect x={-27} y={-52} width={54} height={108} rx={6} fill={`url(#${id}-can)`} />
        <rect x={-27} y={-18} width={54} height={40} fill="#f0c000" />
        <path d="M-18-10h36M-18 6h24" stroke="#fff" strokeWidth={5} strokeLinecap="round" opacity={0.75} />
        <ellipse cx={0} cy={-52} rx={27} ry={8} fill="#eef1f3" stroke="#b9c0c6" strokeWidth={2} />
        <ellipse cx={5} cy={-53} rx={8} ry={3} fill="none" stroke="#8a939c" strokeWidth={2.5} />
        <path d="M-18-40v84" stroke="#fff" strokeWidth={6} strokeLinecap="round" opacity={0.55} />
      </g>
    );
  if (cat === "paper_cardboard")
    return (
      <g>
        <path d="M-40-6 6 12v52l-46-18Z" fill="#c38a33" />
        <path d="m6 12 40-18v52L6 64Z" fill="#a3701f" />
        <path d="M-40-6-2-24l48 18-40 18Z" fill="#dcab5d" />
        <path d="M-40-6-56-30-14-46l12 22Z" fill="#e8bd73" />
        <path d="m46-6 14-26-40-14-22 22Z" fill="#d6a14e" />
        <path d="M-19 3 25-15" stroke="#f3d9a6" strokeWidth={6} strokeLinecap="round" />
      </g>
    );
  if (cat === "other")
    return (
      <g>
        <path d="M-20-42C-38-42-40-18-27-8c10 8 10 18 0 27-13 12-7 35 15 35h24c22 0 28-23 15-35-10-9-10-19 0-27C40-18 38-42 20-42Z"
          fill="#f6e7bd" stroke="#dcb969" strokeWidth={3} />
        <path d="M-20-42c8-8 32-8 40 0-7 7-33 7-40 0Z" fill="#d8413a" />
        <path d="M-12 54c6 6 18 6 24 0-6-5-18-5-24 0Z" fill="#d8413a" />
        <ellipse cx={-5} cy={4} rx={3.5} ry={6} fill="#6b3f1f" />
        <ellipse cx={6} cy={12} rx={3.5} ry={6} fill="#6b3f1f" />
        <path d="M0-46c1-9 4-14 8-17" stroke="#6b3f1f" strokeWidth={4} strokeLinecap="round" fill="none" />
        <path d="M8-60c8-8 18-8 24-4-7 8-16 9-24 4Z" fill="#3fae49" />
      </g>
    );
  return (
    <g>
      <path d="M-10-66h20v10c0 8 12 13 12 13 6 5 6 12 6 19v88c0 12-12 12-12 12h-32s-12 0-12-12v-88c0-7 0-14 6-19 0 0 12-5 12-13Z"
        fill={`url(#${id}-pet)`} stroke="#8fc0ee" strokeWidth={2} />
      <path d="M-25-2h50M-25 22h50M-25 46h50" stroke="#b6dafa" strokeWidth={5} strokeLinecap="round" />
      <path d="M-14-26v86" stroke="#fff" strokeWidth={6} strokeLinecap="round" opacity={0.8} />
      <rect x={-13} y={-74} width={26} height={7} rx={2} fill="#1f63d6" />
      <rect x={-14} y={-88} width={28} height={16} rx={5} fill="#2f7fe0" />
    </g>
  );
}

/** The flyer's grey plate with its mint light strips, centred on x = 200, top face at y 226-256. */
function Plate() {
  return (
    <g className="fa-plate">
      <ellipse cx={200} cy={282} rx={150} ry={10} fill="#1f2226" opacity={0.08} />
      <path d="M66 256h268v14c0 5-4 8-9 8H75c-5 0-9-3-9-8Z" fill="#c4ccd3" />
      <path d="M114 226h172l48 30H66Z" fill="#eef1f3" stroke="#dde2e6" strokeWidth={2} strokeLinejoin="round" />
      {[[92, 164], [236, 308]].map(([a, b]) => (
        <g key={a} className="fa-strip">
          <path d={`M${a} 267H${b}`} stroke="var(--scan)" strokeWidth={9} strokeLinecap="round" opacity={0.35} filter="url(#fa-blur)" />
          <path d={`M${a} 267H${b}`} stroke="var(--scan)" strokeWidth={4} strokeLinecap="round" />
        </g>
      ))}
    </g>
  );
}

function Sparks({ x, y, a = 0 }: { x: number; y: number; a?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${a})`}>
      <g className="fa-spark">
        <path d="M0-26v-14M18-18l9-10M-18-18l-9-10" stroke="var(--brand-leaf)" strokeWidth={6} strokeLinecap="round" />
      </g>
    </g>
  );
}

function Defs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-pet`} x1="0" x2="1">
        <stop offset="0" stopColor="#dcefff" />
        <stop offset="0.55" stopColor="#bfe0fb" />
        <stop offset="1" stopColor="#93c4ef" />
      </linearGradient>
      <linearGradient id={`${id}-can`} x1="0" x2="1">
        <stop offset="0" stopColor="#c9cfd4" />
        <stop offset="0.4" stopColor="#f4f6f7" />
        <stop offset="1" stopColor="#9aa3ab" />
      </linearGradient>
      <radialGradient id={`${id}-halo`}>
        <stop offset="0.55" stopColor="var(--c, var(--brand-leaf))" stopOpacity={0.22} />
        <stop offset="1" stopColor="var(--c, var(--brand-leaf))" stopOpacity={0} />
      </radialGradient>
      <filter id="fa-blur" x="-20%" y="-200%" width="140%" height="500%"><feGaussianBlur stdDeviation={4} /></filter>
    </defs>
  );
}

/** Mini machine of flyer screen 05: four bins around the plate, which turns toward `cat`'s bin, tips and drops the waste.
 *  `bins` gives each bin's screen direction (degrees clockwise from east), as dropDirection computes it. */
function Sorting({ cat, bins, id }: { cat: Category; bins: Record<Category, number>; id: string }) {
  const at = (c: Category) => [200 + 112 * Math.cos((bins[c] * Math.PI) / 180), 180 + 56 * Math.sin((bins[c] * Math.PI) / 180)];
  const bin = (c: Category) => {
    const [x, y] = at(c);
    return (
      <g key={c} className={c === cat ? "fa-bin is-target" : "fa-bin"} style={binVars(c)} transform={`translate(${x} ${y})`}>
        <path d="M-46 0v40c0 6 5 10 11 10h70c6 0 11-4 11-10V0Z" fill="#d7dde2" />
        <path d="M-46 0v40c0 6 5 10 11 10h24V0Z" fill="#e7ebee" />
        <rect x={-46} y={-23} width={92} height={46} rx={14} fill="#2b2e33" stroke="var(--c)" strokeWidth={7} className="fa-rim" />
      </g>
    );
  };
  const back = ORDER.filter((c) => Math.sin((bins[c] * Math.PI) / 180) < 0);
  const front = ORDER.filter((c) => !back.includes(c));
  return (
    <g>
      <ellipse cx={200} cy={250} rx={175} ry={34} fill="#1f2226" opacity={0.07} />
      {back.map(bin)}
      <rect x={192} y={180} width={16} height={46} rx={4} fill="#5e646b" />
      <g transform="translate(200 180) scale(1 0.5)">
        <g className="fa-spin"><path d="M-62 0a62 62 0 0 1 104-45M62 0a62 62 0 0 1-104 45" stroke="var(--brand-leaf)" strokeWidth={7}
          fill="none" strokeLinecap="round" markerEnd={`url(#${id}-tip)`} /></g>
        <g className="fa-turn" style={{ "--to": `${bins[cat]}deg` } as React.CSSProperties}>
          <g className="fa-tip">
            <rect x={-46} y={-46} width={92} height={92} rx={14} fill="#eef1f3" stroke="#c4ccd3" strokeWidth={4} />
            <path d="M-46-30h92M-46 30h92" stroke="#c4ccd3" strokeWidth={4} />
          </g>
          <g className="fa-slide"><g transform="rotate(90) scale(0.8 0.5)"><Item cat={cat} id={id} /></g></g>
        </g>
      </g>
      {front.map(bin)}
      <defs>
        <marker id={`${id}-tip`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M0 0 10 5 0 10Z" fill="var(--brand-leaf)" />
        </marker>
      </defs>
    </g>
  );
}

export function FlyerArt({ scene, cat, bins }: { scene: ArtScene; cat: Category | null; bins?: Record<Category, number> }) {
  const id = useId().replace(/:/g, "");
  if (scene === "done")
    return (
      <svg viewBox="-125 -125 250 250" className="fa done-mark" aria-hidden>
        <circle r={72} className="fa-ripple" />
        {LEAVES.map(([x, y, a], i) => (
          <g key={i} transform={`translate(${x} ${y}) rotate(${a})`}>
            <g className="fa-drift" style={{ animationDelay: `${i * -0.7}s` }}>
              <path className="done-leaf" d="M0 0C-8-9-8-21 0-30 8-21 8-9 0 0Z" style={{ animationDelay: `${200 + i * 60}ms` }} />
            </g>
          </g>
        ))}
        <circle r={72} className="done-disc" />
        <path d="M-32 2-9 25 34-22" className="done-tick" />
      </svg>
    );
  return (
    <svg viewBox="0 0 400 320" className={`fa fa-${scene}`} aria-hidden style={cat ? binVars(cat) : undefined}>
      <Defs id={id} />
      {scene === "place" && (
        <>
          <Plate />
          <path className="fa-arrow" d="M186 168h28v26h18l-32 30-32-30h18Z" fill="var(--brand-leaf)" />
          <g className="fa-drop">
            <g transform="translate(236 102) rotate(-8) scale(0.78)"><Item cat={null} id={id} /></g>
            <path d="M420 6 316 54" stroke="#2f8f3a" strokeWidth={46} strokeLinecap="round" />
            <path d="M420 6 330 47" stroke="#3fae49" strokeWidth={40} strokeLinecap="round" />
            <path d="M332 46 320 52" stroke="#e8f5e5" strokeWidth={42} strokeLinecap="round" />
            <path d="M300 44c-14-10-38-10-58 2-10 6-8 18 2 20l24-2c-8 6-14 14-10 20 4 5 12 2 18-4l22-18c8-6 10-14 2-18Z" fill="#f2c29b" />
            <path d="M246 46c-4 6-4 14 2 18M240 58c-2 6 0 12 6 14" stroke="#d99f74" strokeWidth={3} fill="none" strokeLinecap="round" />
          </g>
          <Sparks x={150} y={96} a={-30} />
        </>
      )}
      {scene === "analyzing" && (
        <>
          <Plate />
          <g className="fa-ring"><path d="M136 150a64 15 0 0 1 128 0" stroke="var(--scan)" strokeWidth={4} fill="none" opacity={0.5} /></g>
          <g className="fa-ring fa-ring-2"><path d="M136 150a64 15 0 0 1 128 0" stroke="var(--scan)" strokeWidth={4} fill="none" opacity={0.5} /></g>
          <g transform="translate(200 150)"><Item cat={null} id={id} /></g>
          {[0, 1].map((i) => (
            <g key={i} className={i ? "fa-ring fa-ring-2" : "fa-ring"}>
              <path d="M136 150a64 15 0 0 0 128 0" stroke="var(--scan)" strokeWidth={10} fill="none" opacity={0.3} filter="url(#fa-blur)" />
              <path d="M136 150a64 15 0 0 0 128 0" stroke="var(--scan)" strokeWidth={4.5} fill="none" strokeLinecap="round" />
            </g>
          ))}
          <g className="fa-brackets" stroke="var(--scan)" strokeWidth={7} strokeLinecap="round" fill="none">
            <path d="M112 76V52h26M288 76V52h-26M112 216v24h26M288 216v24h-26" />
          </g>
        </>
      )}
      {scene === "result" && (
        <>
          <circle cx={200} cy={156} r={118} fill={`url(#${id}-halo)`} className="fa-halo" />
          <circle cx={200} cy={156} r={96} fill="color-mix(in srgb, var(--c, var(--brand-leaf)) 14%, white)" />
          <circle cx={200} cy={156} r={96} className="fa-pulse" fill="none" stroke="var(--c, var(--brand-leaf))" strokeWidth={3} />
          <g transform="translate(200 156)"><g className="fa-float"><g transform="rotate(24)"><Item cat={cat} id={id} /></g></g></g>
          <Sparks x={300} y={66} a={35} />
        </>
      )}
      {scene === "sorting" && cat && bins && <Sorting cat={cat} bins={bins} id={id} />}
    </svg>
  );
}
