import { SAYS } from "./Decals";
import { type ArtScene, FlyerArt } from "./FlyerArt";
import { artFor, kioskView, moodFor, useWelcomeSwap } from "./Kiosk";
import { depositLine } from "./impact";
import { Logo } from "./Logo";
import { Mascot } from "./Mascot";
import { binVars, type CameraInfo, type Category, CATEGORY, type Config, dropDirection, isCategory, ORDER, screenFor, type SystemState } from "./model";
import { BIN_ICON } from "./Twin";

const SHOWS_CAT = new Set(["result", "rotating", "tilting", "done"]);

/** The machine's own screen, one flyer card per step: words and mascot from the kiosk, the flyer's illustration.
 *  Laid out at 1280 x 750 px; the 3D view scales it onto the screen of the machine. */
export function ScreenCard({ sys, config, camera }: { sys: SystemState; config: Config; camera: CameraInfo | null }) {
  const cat = isCategory(sys.category) ? sys.category : null;
  const screen = screenFor(sys.state, camera);
  const place = useWelcomeSwap();
  const v = kioskView(screen, cat, place);
  const showCat = cat && SHOWS_CAT.has(screen) ? cat : null;
  // The 3D machine shows the real mechanism, so its screen can play the flyer's sorting animation.
  const art: ArtScene | null = screen === "rotating" || screen === "tilting" ? (showCat ? "sorting" : null) : artFor(screen, place);
  const bins = Object.fromEntries(ORDER.map((c) => [c, dropDirection(config.bins[c], config.home)])) as Record<Category, number>;
  const Icon = v.icon;
  const mood = moodFor(screen, place);
  const CatIcon = showCat && BIN_ICON[showCat];
  return (
    <div className={`sc screen-${screen}${art ? "" : " no-art"}`} style={showCat ? binVars(showCat) : undefined}>
      <Logo />
      <div className={`sc-copy ${v.tone ?? ""}`} key={`${screen}${screen === "welcome" ? +place : ""}`}>
        {Icon && <span className="sc-icon"><Icon aria-hidden strokeWidth={1.75} /></span>}
        <h2>{v.title}</h2>
        {v.detail && <p>{v.detail}</p>}
        {screen === "done" && depositLine(cat) && <p className="sc-impact">{depositLine(cat)}</p>}
        {screen === "done" && <p className="sc-next">Prêt pour le suivant.</p>}
      </div>
      <div className="sc-mascot">
        <span className="sc-say" key={mood}>{SAYS[mood]}</span>
        <Mascot mood={mood} />
      </div>
      {art && <div className="sc-art"><FlyerArt key={art} scene={art} cat={showCat} bins={bins} /></div>}
      {showCat && CatIcon && (
        // Under the illustration, as on flyer screen 04.
        <div className="sc-side">
          <span className="sc-pill"><b><CatIcon aria-hidden strokeWidth={2} /></b>{CATEGORY[showCat].short}</span>
          {screen === "result" && <span className="sc-conf">Confiance {Math.round((sys.confidence ?? 0) * 100)} %</span>}
        </div>
      )}
    </div>
  );
}
