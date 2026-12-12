// Design system primitives. Styling lives in styles.css under the matching class names.
import type { LucideIcon } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react";

export type Tone = "ok" | "warn" | "danger" | "info" | "neutral";

export function Card({ title, icon: Icon, actions, children, className = "" }: {
  title?: string; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`card ${className}`} aria-label={title}>
      {title && (
        <header className="card-head">
          <h2>{Icon && <Icon aria-hidden size={16} strokeWidth={2} />}{title}</h2>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Badge({ tone = "neutral", dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={`badge tone-${tone}`}>
      {dot && <span className="dot" aria-hidden />}
      {children}
    </span>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost"; icon?: LucideIcon;
};

export function Button({ variant = "secondary", icon: Icon, children, className = "", ...rest }: ButtonProps) {
  return (
    <button className={`btn btn-${variant} ${className}`} {...rest}>
      {Icon && <Icon aria-hidden size={16} strokeWidth={2} />}
      {children}
    </button>
  );
}

/** Empty, offline and error states share one shape: icon, what happened, what to do. */
export function Message({ icon: Icon, tone = "neutral", title, children }: {
  icon: LucideIcon; tone?: Tone; title: string; children?: ReactNode;
}) {
  return (
    <div className={`message tone-${tone}`}>
      <Icon aria-hidden size={20} strokeWidth={1.75} />
      <div>
        <p className="message-title">{title}</p>
        {children && <p className="message-body">{children}</p>}
      </div>
    </div>
  );
}

export const Skeleton = ({ height = "1rem" }: { height?: string }) => (
  <span className="skeleton" style={{ height }} aria-hidden />
);

export const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts up to `value` once it is visible, then follows live changes. Text stays the true value for readers. */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString("fr-FR") }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  const seen = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduceMotion()) return setShown(value);
    let raf = 0;
    const run = () => {
      const start = performance.now(), a = from.current;
      const step = (t: number) => {
        const k = Math.min(1, (t - start) / 1400);
        const v = a + (value - a) * (1 - (1 - k) ** 4); // ease-out quart
        setShown(v);
        if (k < 1) raf = requestAnimationFrame(step);
        else from.current = value;
      };
      raf = requestAnimationFrame(step);
    };
    if (seen.current) run();
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !seen.current) { seen.current = true; run(); io.disconnect(); }
    }, { threshold: 0.4 });
    if (!seen.current) io.observe(el);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [value]);
  return <span ref={ref} aria-label={format(value)}><span aria-hidden>{format(shown)}</span></span>;
}

