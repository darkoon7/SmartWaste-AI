// #/blueprint: the blueprint film of the turn-and-tilt mechanism, served from public/blueprint/.
export function Blueprint() {
  return (
    <div className="blueprint">
      <video className="bp-layer" src="/blueprint/smartwaste-blueprint.mp4" controls autoPlay muted loop playsInline
        aria-label="Film technique du mécanisme tourner-pencher de SmartWaste AI" />
    </div>
  );
}
