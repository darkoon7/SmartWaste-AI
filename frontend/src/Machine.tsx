import { CircleHelp, ScanSearch } from "lucide-react";
import { useState } from "react";
import { post, useCamera, useConfig, useSystem } from "./api";
import { CameraView } from "./CameraView";
import { SimTools, STATE_LABEL, Steps } from "./Dashboard";
import { Machine3D } from "./Machine3D";
import { binVars, CATEGORY, isCategory, type SystemState } from "./model";
import { Shell } from "./Shell";
import { BIN_ICON } from "./Twin";
import { Card, Skeleton } from "./ui";

const HAS_RESULT = new Set(["CLASSIFIED", "ROTATING", "TILTING", "RETURNING", "COMPLETED"]);

/** What the camera saw and what the machine does about it: live detection above, the 3D machine below. */
export function Machine() {
  const { sys, online } = useSystem();
  const config = useConfig(online);
  const camera = useCamera(online);
  const [notice, setNotice] = useState<string | null>(null);
  const act = (p: Promise<unknown>, done?: string) => {
    setNotice(null);
    p.then(() => done && setNotice(done), (e: Error) => setNotice(`Action refusée : ${e.message}`));
  };

  return (
    <Shell title="Vue machine" online={online} status={STATE_LABEL[sys?.state ?? ""] ?? sys?.state ?? "…"}
      simulation={config ? config.mode === "simulation" : undefined}>
      <main className="machine-main">
        <section className="machine-cam" aria-label="Caméra et détection">
          <CameraView camera={camera} sys={sys} />
          <Card title="Détection" icon={ScanSearch} className="machine-detect">
            {sys ? <Detection sys={sys} /> : <Skeleton height="8rem" />}
            {sys && <Steps state={sys.state} />}
            {config?.mode === "simulation" && (
              <SimTools idle={sys?.state === "IDLE"} sys={sys} act={act} reset={() => act(post("/api/reset"), "Système réarmé.")} />
            )}
            {notice && <p className="notice" role="status">{notice}</p>}
          </Card>
        </section>

        <section className="machine-stage" aria-label="La benne en 3D">
          {sys && config ? <Machine3D sys={sys} config={config} camera={camera} /> : <Skeleton height="100%" />}
          <p className="machine-hint">Faites glisser pour tourner autour de la benne.</p>
        </section>
      </main>
    </Shell>
  );
}

function Detection({ sys }: { sys: SystemState }) {
  const cat = isCategory(sys.category) && HAS_RESULT.has(sys.state) ? sys.category : null;
  if (cat) {
    const Icon = BIN_ICON[cat];
    const pct = Math.round((sys.confidence ?? 0) * 100);
    return (
      <div className="detect" style={binVars(cat)} aria-live="polite">
        <span className="detect-chip"><Icon aria-hidden /></span>
        <div className="detect-body">
          <p className="detect-title">{CATEGORY[cat].label}</p>
          <div className="meter" role="meter" aria-label="Confiance" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ transform: `scaleX(${pct / 100})` }} />
          </div>
        </div>
        <p className="detect-pct">{pct} %</p>
      </div>
    );
  }
  const text =
    sys.state === "IDLE" ? "Posez un déchet sur le socle." :
    sys.state === "OBJECT_DETECTED" || sys.state === "ANALYZING" ? "Analyse de l'image…" :
    sys.state === "UNCERTAIN" ? "Objet non reconnu : le socle ne bouge pas." :
    STATE_LABEL[sys.state] ?? sys.state;
  return (
    <div className="detect is-empty" aria-live="polite">
      <span className="detect-chip"><CircleHelp aria-hidden /></span>
      <p className="detect-title">{text}</p>
    </div>
  );
}
