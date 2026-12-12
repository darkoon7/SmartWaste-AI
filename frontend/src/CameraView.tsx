import { Unplug, VideoOff } from "lucide-react";
import { CATEGORY, type CameraInfo, isCategory, type SystemState } from "./model";
import { Message, Skeleton } from "./ui";

const IN_CYCLE = new Set(["ANALYZING", "CLASSIFIED", "ROTATING", "TILTING", "RETURNING", "COMPLETED", "UNCERTAIN"]);

const PRESENCE: Record<string, string> = {
  empty: "Plateau vide", settling: "Objet en cours de pose", ready: "Analyse lancée",
  occupied: "Objet déjà analysé", camera_offline: "Pas d'image", starting: "Démarrage",
  warming_up: "Réglage de l'exposition", shifted: "Vue changée : caméra déplacée ?",
};
export const presenceLabel = (p?: string) => PRESENCE[p ?? ""] ?? p ?? "–";

/** Live ESP32-CAM feed with the real presence area drawn on top, labelled with the current classification. */
export function CameraView({ camera, sys }: { camera: CameraInfo | null; sys: SystemState | null }) {
  if (camera === null) return <div className="feed"><Skeleton height="100%" /></div>;
  // No image: keep the 4:3 frame so the layout does not collapse, with the reason in it.
  if (!camera.enabled)
    return (
      <div className="feed feed-empty">
        <Message icon={VideoOff} title="Aucune caméra configurée">
          Renseignez <code>"camera"</code> dans <code>config/settings.json</code>, puis redémarrez le serveur.
        </Message>
      </div>
    );
  if (!camera.connected)
    return (
      <div className="feed feed-empty">
        <Message icon={Unplug} tone="warn" title="ESP32-CAM injoignable">
          Vérifiez son alimentation et le Wi-Fi. Reconnexion automatique toutes les 2 s.
        </Message>
      </div>
    );

  const r = camera.region;
  const cat = sys && IN_CYCLE.has(sys.state) && isCategory(sys.category) ? CATEGORY[sys.category] : null;
  const tag = cat
    ? `${cat.label} ${Math.round((sys?.confidence ?? 0) * 100)} %`
    : sys?.state === "UNCERTAIN" ? "Non reconnu" : "Objet détecté";

  return (
    <figure className="feed">
      <img src="/api/camera.mjpg" alt="Image en direct de l'ESP32-CAM au-dessus du plateau" />
      {r && (
        <div
          className="feed-region"
          style={{
            left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%`,
            ...(cat && ({ "--c": cat.color, "--on": cat.ink } as React.CSSProperties)),
          }}
        >
          <span>{tag}</span>
        </div>
      )}
      <figcaption>
        <span className={camera.presence === "camera_offline" ? "live is-stale" : "live"}>
          <span className="dot" aria-hidden />{camera.presence === "camera_offline" ? "Image figée" : "En direct"}
        </span>
        <span>{camera.fps ? `${camera.fps.toLocaleString("fr-FR")} img/s` : "–"}</span>
        <span>{presenceLabel(camera.presence)}</span>
      </figcaption>
    </figure>
  );
}
