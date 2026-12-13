import type { ReactNode } from "react";
import { Root as Progress, Indicator as ProgressIndicator } from "@radix-ui/react-progress";
import styles from "./StatusVisuals.module.css";

type Tone = "positive" | "info" | "warning" | "danger" | "neutral";

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <span className={styles.pill} data-tone={tone}>{children}</span>;
}

export function StatGrid({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  return <dl className={[styles.stats, className].filter(Boolean).join(" ")} aria-label={label}>{children}</dl>;
}

export function Stat({ label, value, detail, icon, tone = "neutral" }: {
  label: string; value: ReactNode; detail?: ReactNode; icon?: ReactNode; tone?: Tone;
}) {
  return <div className={icon ? `${styles.stat} ${styles.statWithIcon}` : styles.stat} data-tone={tone}>
    <dt>{label}{icon && <span aria-hidden="true" className={styles.statIcon}>{icon}</span>}</dt>
    <dd><span>{value}</span>{detail && <small>{detail}</small>}</dd>
  </div>;
}

export function ProgressTrack({ limit, segments, label, value }: {
  limit: number; segments: { value: number; tone: Tone }[]; label: string;
  value?: number;
}) {
  const maximum = Math.max(0, Number.isFinite(limit) ? limit : 0);
  let available = maximum;
  const parts = segments.map(({ value, tone }) => {
    const shown = Math.min(available, Math.max(0, Number.isFinite(value) ? value : 0));
    available -= shown;
    return { width: maximum > 0 ? shown / maximum * 100 : 0, tone };
  });

  const current = value ?? (segments.length === 1 ? segments[0].value : undefined);
  const measured = current !== undefined && Number.isFinite(current) && maximum > 0;
  if (!measured) return <span className={styles.track} role="img" aria-label={label}>
    {parts.map(({ width, tone }, index) => width > 0 &&
      <span key={index} aria-hidden="true" data-tone={tone} style={{ width: width + "%" }} />)}
  </span>;

  return <Progress asChild value={Math.min(maximum, Math.max(0, current))} max={maximum} aria-label={label}>
    <span className={styles.track}>{parts.map(({ width, tone }, index) => width > 0 &&
      <ProgressIndicator key={index} asChild>
        <span aria-hidden="true" data-tone={tone} style={{ width: width + "%" }} />
      </ProgressIndicator>)}</span>
  </Progress>;
}

export function Legend({ items }: { items: { label: ReactNode; tone: Tone }[] }) {
  return <ul className={styles.legend}>{items.map(({ label, tone }, index) =>
    <li key={index}><span data-tone={tone} aria-hidden="true" />{label}</li>)}</ul>;
}

export function ProcessSteps({ labels, current, finished = false }: {
  labels: string[]; current: number; finished?: boolean;
}) {
  return <ol className={styles.steps} aria-label="Các bước thực hiện">
    {labels.map((label, index) => {
      const done = finished || index < current;
      return <li key={label} data-state={done ? "done" : index === current ? "current" : "upcoming"}
        aria-current={!finished && index === current ? "step" : undefined}>
        <span aria-hidden="true">{done ? "✓" : index + 1}</span>{label}
      </li>;
    })}
  </ol>;
}
