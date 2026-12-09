import { moodFor, useWelcomeSwap } from "./Kiosk";
import { Mascot, type Mood } from "./Mascot";
import { type CameraInfo, screenFor, type SystemState } from "./model";

/** Emblem for the machine: the flyer's two leaves inside a recycling loop. */
export function Emblem() {
  return (
    <svg viewBox="0 0 120 120" className="emblem" aria-hidden>
      <circle cx="60" cy="60" r="55" className="emblem-disc" />
      <path d="M60 17a43 43 0 1 1-37.2 21.5" className="emblem-loop" />
      <path d="M14.5 30.5 23 45l10.5-12.2Z" className="emblem-arrow" />
      <g transform="translate(26 25) scale(2.9)">
        <path d="M11.5 21C5.5 20 1.6 15 2.2 6.6c6 .6 9.6 5.2 9.3 14.4Z" fill="var(--brand-leaf)" />
        <path d="M12.5 21c-.6-8.6 3.2-14.3 9.6-16 .9 8.4-2.9 14.6-9.6 16Z" fill="var(--brand-leaf-2)" />
      </g>
    </svg>
  );
}

/** Front decal of the machine, laid out at 700 x 720 px: emblem, name and the flyer's slogan. */
export function FrontDecal() {
  return (
    <div className="decal decal-front">
      <Emblem />
      <b>SmartWaste AI</b>
      <span>L'écran accompagne.<br />La machine trie.</span>
    </div>
  );
}

/** What the mascot says in each pose: short, like a speech bubble on a sticker. */
const SAYS: Record<Mood, string> = {
  wave: "Bonjour !", point: "Posez-le ici !", think: "Hmm… je réfléchis", thumbs: "Bien vu !", eureka: "Trouvé !",
  watch: "C'est parti !", cheer: "Bravo !", bye: "Merci, au revoir !", puzzled: "Je ne le reconnais pas…", concern: "Oups, une pause",
};

/** Side decal, laid out at 480 x 600 px: the mascot, in the same mood as the screen, with a speech bubble. */
export function SideDecal({ sys, camera }: { sys: SystemState; camera: CameraInfo | null }) {
  const place = useWelcomeSwap();
  const mood = moodFor(screenFor(sys.state, camera), place);
  return (
    <div className="decal decal-side">
      <span className="decal-say" key={mood}>{SAYS[mood]}</span>
      <Mascot mood={mood} />
    </div>
  );
}
