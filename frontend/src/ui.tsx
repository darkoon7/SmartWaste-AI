// Design system primitives. Styling lives in styles.css under the matching class names.
import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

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
