import type { ReactNode } from "react";
import { UI_FR, titleFr } from "../i18n/fr";

/** Arabic text with its French translation underneath. */
export function Bi({ ar, fr, className = "" }: { ar: ReactNode; fr?: string | null; className?: string }) {
  const f = fr === undefined ? (typeof ar === "string" ? UI_FR[ar] ?? titleFr(ar) : "") : fr;
  // when the French line is shown, drop Latin-only parentheses from the Arabic line (avoids duplicates and bidi mess)
  if (f && typeof ar === "string") ar = ar.replace(/\s*\((?=[^)]*[A-Za-z])[^()\u0600-\u06FF]*\)/g, "");
  return (
    <span className={"bi " + className}>
      <span className="ar">{ar}</span>
      {f ? (
        <span className="fr" lang="fr" dir="ltr">
          {f}
        </span>
      ) : null}
    </span>
  );
}

const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

const PATHS: Record<string, ReactNode> = {
  scan: <path {...S} d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M7 12h10M12 7v10" />,
  ai: (
    <g {...S}>
      <rect x="5" y="7" width="14" height="11" rx="3" />
      <path d="M12 3v4M9 12h.01M15 12h.01M9 15h6M2 12h3M19 12h3" />
    </g>
  ),
  report: <path {...S} d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M9 13h6M9 17h6M9 9h2" />,
  live: <path {...S} d="M3 12h4l3-7 4 14 3-7h4" />,
  workshop: <path {...S} d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />,
  settings: (
    <g {...S}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.7H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10.3 3V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </g>
  ),
  plug: <path {...S} d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" />,
  car: (
    <g {...S}>
      <path d="M3 16v-3l2-5a2 2 0 0 1 1.9-1.4h10.2A2 2 0 0 1 19 8l2 5v3a1 1 0 0 1-1 1h-1M5 17H4a1 1 0 0 1-1-1M3 13h18" />
      <circle cx="7.5" cy="17" r="2" />
      <circle cx="16.5" cy="17" r="2" />
    </g>
  ),
  user: <path {...S} d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z" />,
  bolt: <path {...S} d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  chip: (
    <g {...S}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
    </g>
  ),
  gauge: <path {...S} d="M12 14l4-4M3.5 18a9 9 0 1 1 17 0" />,
  shield: <path {...S} d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
  link: <path {...S} d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />,
  alert: <path {...S} d="M12 3 2 20h20zM12 10v4M12 17h.01" />,
  check: <path {...S} d="M5 12l5 5 9-10" />,
  pin: <path {...S} d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
  camera: (
    <g {...S}>
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </g>
  ),
  edit: <path {...S} d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  list: <path {...S} d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  tool: <path {...S} d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />,
  print: <path {...S} d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M6 14h12v7H6z" />,
  download: <path {...S} d="M12 3v12M7 10l5 5 5-5M4 21h16" />,
  send: <path {...S} d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />,
  stop: <rect {...S} x="6" y="6" width="12" height="12" rx="2" />,
  odometer: (
    <g {...S}>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 13l3-3M8 21h8M7 13h.01M17 13h.01M12 8h.01" />
    </g>
  ),
  factory: <path {...S} d="M3 21V10l6 3V10l6 3V6l6 3v12zM7 17h2M11 17h2M15 17h2" />,
  sim: (
    <g {...S}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4M7 10l2 2 4-4" />
    </g>
  ),
  usb: <path {...S} d="M12 2v14M8 6l4-4 4 4M7 11v2a5 5 0 0 0 10 0v-2M12 18v4" />,
  bluetooth: <path {...S} d="m7 7 10 10-5 5V2l5 5L7 17" />,
  deal: <path {...S} d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01" />,
};

export function Ico({ name, size = 20 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="ico" aria-hidden>
      {PATHS[name] ?? PATHS.list}
    </svg>
  );
}

export function Card({ icon, title, fr, children, className = "", actions, step }: { icon?: string; title: string; fr?: string; children: ReactNode; className?: string; actions?: ReactNode; step?: number }) {
  return (
    <section className={"card " + className}>
      <header className="card-h">
        {step !== undefined ? <span className="step">{step}</span> : icon ? <span className="card-ico"><Ico name={icon} /></span> : null}
        <h2>
          <Bi ar={title} fr={fr} />
        </h2>
        {actions && <div className="card-actions">{actions}</div>}
      </header>
      <div className="card-b">{children}</div>
    </section>
  );
}

export function Btn({ icon, ar, fr, kind = "default", big, ...rest }: { icon?: string; ar: string; fr?: string; kind?: "primary" | "alt" | "default" | "danger" | "ghost"; big?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={`btn ${kind} ${big ? "big" : ""} ${rest.className ?? ""}`}>
      {icon && <Ico name={icon} size={big ? 22 : 18} />}
      <Bi ar={ar} fr={fr} />
    </button>
  );
}
