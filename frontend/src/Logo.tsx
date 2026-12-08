/** Mark: four bins around the central plate. */
export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="-12 -12 24 24" aria-hidden="true">
        <rect x={-11} y={-3.5} width={5} height={7} rx={1.5} fill="var(--bin-plastic)" />
        <rect x={6} y={-3.5} width={5} height={7} rx={1.5} fill="var(--bin-paper)" />
        <rect x={-3.5} y={-11} width={7} height={5} rx={1.5} fill="var(--bin-metal)" />
        <rect x={-3.5} y={6} width={7} height={5} rx={1.5} fill="var(--bin-other)" />
        <rect x={-3.5} y={-3.5} width={7} height={7} rx={2} fill="var(--emerald)" />
      </svg>
      SmartWaste AI
    </span>
  );
}
