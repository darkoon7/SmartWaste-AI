// Activity charts. Every number comes from /api/stats or /api/events: nothing is estimated.
// Colours: --viz-* tokens in styles.css, checked with the dataviz palette validator (light and dark).
// Hover and keyboard focus show the same tooltip; each chart also has a table view.
import { type ReactNode, useRef, useState } from "react";
import { CATEGORY, type Category, countTicks, type HourBucket, ORDER, type Stats } from "./model";

export const VIZ: Record<Category, string> = {
  plastic: "var(--viz-plastic)", paper_cardboard: "var(--viz-paper)", metal: "var(--viz-metal)", other: "var(--viz-other)",
};
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)} %` : "–");
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

type TipData = { value: string; label: string; rows?: [string, string, string?][] };

/** One tooltip per chart, placed above the hovered or focused mark and kept inside the figure. */
function useTip() {
  const ref = useRef<HTMLElement>(null);
  const [tip, setTip] = useState<(TipData & { x: number; y: number }) | null>(null);
  const bind = (data: TipData) => {
    const show = (e: { currentTarget: Element }) => {
      const f = ref.current?.getBoundingClientRect();
      const r = (e.currentTarget.querySelector("[data-mark]") ?? e.currentTarget).getBoundingClientRect();
      if (!f) return;
      const x = Math.min(Math.max(r.left + r.width / 2 - f.left, 84), f.width - 84);
      setTip({ ...data, x, y: r.top - f.top });
    };
    const hide = () => setTip(null);
    return { onPointerEnter: show, onFocus: show, onPointerLeave: hide, onBlur: hide, tabIndex: 0 };
  };
  const node = tip && (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }} aria-hidden>
      <strong>{tip.value}</strong>
      <span>{tip.label}</span>
      {tip.rows?.map(([k, v, color]) => (
        <span key={k} className="viz-tip-row">
          {color && <i style={{ background: color }} />}{k}<b>{v}</b>
        </span>
      ))}
    </div>
  );
  return { ref, bind, node };
}

function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <details className="viz-data">
      <summary>Voir les données</summary>
      <table>
        <thead><tr>{head.map((h, i) => <th key={h} className={i ? "r" : ""}>{h}</th>)}</tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={head.length} className="muted">Aucune donnée</td></tr>}{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? "r num" : ""}>{c}</td>)}</tr>)}</tbody>
      </table>
    </details>
  );
}

/** Outcome of every recorded cycle as one thin segmented bar. */
export function StatusSplit({ stats, parts }: { stats: Stats | null; parts: [string, string, string][] }) {
  const { ref, bind, node } = useTip();
  const total = stats?.total ?? 0;
  return (
    <div className="viz-split-wrap" ref={ref as React.RefObject<HTMLDivElement>}>
      <div className="split" role="img"
        aria-label={parts.map(([k, l]) => `${l} ${stats?.by_status[k] ?? 0}`).join(", ")}>
        {parts.map(([k, label, tone]) => {
          const n = stats?.by_status[k] ?? 0;
          return n > 0 && (
            <span key={k} className={`tone-${tone}`} style={{ flexGrow: n }} data-mark
              {...bind({ value: String(n), label: `${label}, ${pct(n, total)} des cycles` })} />
          );
        })}
      </div>
      {node}
    </div>
  );
}

/** Sorted deposits per bin: horizontal bars from one baseline, count at the tip. */
export function BinBars({ stats }: { stats: Stats | null }) {
  const { ref, bind, node } = useTip();
  const counts = ORDER.map((c) => stats?.sorted_by_bin[c] ?? 0);
  const sorted = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);
  return (
    <figure className="chart viz" ref={ref}>
      <figcaption>
        <span>Répartition par bac</span>
        <span className="viz-sub"><b>{stats ? sorted : "–"}</b> {sorted > 1 ? "dépôts triés" : "dépôt trié"}</span>
      </figcaption>
      <ul className="viz-bins">
        {ORDER.map((c, i) => {
          const n = counts[i];
          return (
            <li key={c} style={{ "--viz-c": VIZ[c] } as React.CSSProperties}
              aria-label={`Bac ${CATEGORY[c].bin}, ${CATEGORY[c].label} : ${plural(n, "dépôt")}, ${pct(n, sorted)} des tris`}
              {...bind({ value: plural(n, "dépôt"), label: `Bac ${CATEGORY[c].bin} · ${CATEGORY[c].label}`,
                rows: [["Part des tris", pct(n, sorted)]] })}>
              <span className="viz-bin-name"><i aria-hidden />{CATEGORY[c].label}<small>bac {CATEGORY[c].bin}</small></span>
              <span className="viz-bin-track">
                <span className="viz-bin-bar" data-mark style={{ "--r": n / max } as React.CSSProperties} />
                <span className="viz-bin-val">{stats ? n : "–"}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {node}
      <DataTable head={["Bac", "Dépôts", "Part"]}
        rows={ORDER.map((c, i) => [`${CATEGORY[c].bin} · ${CATEGORY[c].label}`, counts[i], pct(counts[i], sorted)])} />
    </figure>
  );
}

const hourLabel = (t: number) => `${String(new Date(t).getHours()).padStart(2, "0")} h`;

/** Recorded cycles per clock hour, last 24 hours: columns from one baseline, round count ticks. */
export function HourColumns({ buckets }: { buckets: HourBucket[] | null }) {
  const { ref, bind, node } = useTip();
  const data = buckets ?? [];
  const total = data.reduce((n, b) => n + b.total, 0);
  const ticks = countTicks(Math.max(0, ...data.map((b) => b.total)));
  const top = ticks[ticks.length - 1];
  const peak = data.reduce<HourBucket | null>((p, b) => (b.total > (p?.total ?? 0) ? b : p), null);
  return (
    <figure className="chart viz" ref={ref}>
      <figcaption>
        <span>Cycles par heure</span>
        <span className="viz-sub">24 dernières heures · <b>{buckets ? total : "–"}</b></span>
      </figcaption>
      <div className="viz-hours">
        <div className="viz-grid" aria-hidden>
          {ticks.map((t) => <span key={t} style={{ bottom: `${(t / top) * 100}%` }}><em>{t}</em></span>)}
        </div>
        <ol className="viz-cols" aria-label={`${plural(total, "cycle")} sur les dernières 24 heures`}>
          {data.map((b, i) => {
            const last = i === data.length - 1;
            const span = `${hourLabel(b.start)} – ${last ? "maintenant" : hourLabel(b.start + 3_600_000)}`;
            return (
              <li key={b.start} aria-label={`${span} : ${plural(b.total, "cycle")}`}
                {...bind({ value: plural(b.total, "cycle"), label: span, rows: b.total ? [
                  ["Triés", String(b.sorted), "var(--ok)"], ["Incertains", String(b.uncertain), "var(--warn)"],
                  ["Erreurs", String(b.error), "var(--danger)"],
                ] : undefined })}>
                <span className="viz-col" data-mark style={{ "--h": b.total / top } as React.CSSProperties} />
                {b === peak && <b className="viz-peak" style={{ "--h": b.total / top } as React.CSSProperties}>{b.total}</b>}
              </li>
            );
          })}
        </ol>
        {buckets && total === 0 && <p className="viz-empty">Aucun cycle sur les dernières 24 heures</p>}
      </div>
      <div className="viz-x" aria-hidden>
        {data.map((b, i) => (
          <span key={b.start}>
            {i === data.length - 1 ? "maint." : i < data.length - 3 && new Date(b.start).getHours() % 6 === 0 ? hourLabel(b.start) : ""}
          </span>
        ))}
      </div>
      {node}
      <DataTable head={["Heure", "Cycles", "Triés", "Incertains", "Erreurs"]}
        rows={data.filter((b) => b.total).reverse().map((b) => [hourLabel(b.start), b.total, b.sorted, b.uncertain, b.error])} />
    </figure>
  );
}
