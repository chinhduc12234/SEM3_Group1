"use client";
import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Segmented, Tooltip, Skeleton, Card, Empty } from "antd";
import Link from "next/link";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import s from "./dashboard.module.css";
const colors = ["#f45117", "#009e93", "#145470", "#f6a000", "#b5bbc4"];

export function Metrics({
  items,
}: {
  items: {
    label: string;
    value: ReactNode;
    note?: ReactNode;
    icon: ReactNode;
    href?: string;
  }[];
}) {
  const { t } = useLocale();
  return (
    <div className={s.metrics}>
      {items.map(({ label, value, note, icon, href }, i) => {
        const card = (
          <Card
            className={s.tile}
            style={{ "--metric-color": colors[i % colors.length] } as CSSProperties}
          >
            <div className={s.icon} aria-hidden="true">{icon}</div>
            <div>{t(label)}</div>
            <strong>{value ?? "—"}</strong>
            {note != null && <small>{typeof note === "string" ? t(note) : note}</small>}
          </Card>
        );
        return href ? (
          <Link key={label} href={href}>
            {card}
          </Link>
        ) : (
          <div key={label}>{card}</div>
        );
      })}
    </div>
  );
}

export function Ring({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: number }[];
}) {
  const { t } = useLocale();
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  let offset = 0;
  return (
    <section className={s.panel}>
      <h2>{t(title)}</h2>
      <div className={s.distribution}>
        <div className={s.donut}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle
              cx="50"
              cy="50"
              r="41"
              fill="none"
              stroke="#eee"
              strokeWidth="15"
            />
            {rows.map(({ label, value }, i) => {
              const start = offset;
              const size = total ? (100 * value) / total : 0;
              offset += size;
              return (
                <circle
                  key={label}
                  cx="50"
                  cy="50"
                  r="41"
                  pathLength="100"
                  fill="none"
                  stroke={colors[i % colors.length]}
                  strokeWidth="15"
                  strokeDasharray={size + " 100"}
                  strokeDashoffset={-start}
                  transform="rotate(-90 50 50)"
                />
              );
            })}
          </svg>
          <b>{rows.length ? total : "—"}</b>
        </div>
        <div>
          {rows.map(({ label, value }, i) => (
            <div key={label} className={s.legend}>
              <i style={{ background: colors[i % colors.length] }} />
              {t(label)}
              <b>{value}</b>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Timeline({
  dates,
  owner = false,
  error = false,
}: {
  dates?: string[];
  owner?: boolean;
  error?: boolean;
}) {
  const { locale } = useLocale();
  const en = locale === "en";
  const [days, setDays] = useState(30);
  const id = useId();
  const date = new Date();
  const stamps = dates?.map((x) => new Date(x).getTime()) ?? [];
  const points = Array.from({ length: days }, (_, i) => {
    const end = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() - days + i + 2,
    );
    const start = new Date(end);
    start.setDate(start.getDate() - 1);
    return {
      label: start.toLocaleDateString(en ? "en-GB" : "vi-VN", {
        day: "2-digit",
        month: "2-digit",
      }),
      count: stamps.filter((x) => x >= +start && x < +end).length,
    };
  });
  let sum = 0;
  const values = points.map((p) => (sum += p.count));
  const max = Math.ceil(sum / 4) * 4 || 4;
  const line = values.map((v, i) => [
    (i * 600) / (days - 1),
    200 - (v * 200) / max,
  ]);
  let d = "M0 " + line[0][1];
  for (let i = 1; i < days; i++) {
    const mid = (line[i - 1][0] + line[i][0]) / 2;
    d +=
      " C" +
      mid +
      " " +
      line[i - 1][1] +
      " " +
      mid +
      " " +
      line[i][1] +
      " " +
      line[i].join(" ");
  }
  const title = owner
    ? en
      ? "Activity log"
      : "Nhật ký hoạt động"
    : en
      ? "Applications submitted"
      : "Hồ sơ đã gửi";
  return (
    <section className={s.panel}>
      <div className={s.heading}>
        <h2>{title}</h2>
        <Segmented
          value={days}
          onChange={setDays}
          options={[7, 30, 90].map((value) => ({
            value,
            label: value + (en ? " days" : " ngày"),
          }))}
        />
      </div>
      <p>
        {en ? "Cumulative · First page only" : "Lũy kế · Chỉ tính trang đầu"}
        {dates ? " (" + dates.length + ")" : ""}
      </p>
      {!dates && !error ? (
        <Skeleton active />
      ) : !sum || error ? (
        <Empty
          className={s.empty}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            error
              ? en
                ? "Unable to load data"
                : "Chưa tải được dữ liệu."
              : en
                ? "No records in this period"
                : "Không có bản ghi trong kỳ này"
          }
        />
      ) : (
        <div className={s.chart} key={days}>
          {[4, 3, 2, 1, 0].map((n) => (
            <div
              className={s.gridline}
              style={{ top: (4 - n) * 25 + "%" }}
              key={n}
            >
              <span>{(max * n) / 4}</span>
            </div>
          ))}
          <svg
            viewBox="0 0 600 200"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={id} x2="0" y2="1">
                <stop stopColor="#ff642a" stopOpacity=".24" />
                <stop offset="1" stopColor="#ff642a" stopOpacity=".01" />
              </linearGradient>
            </defs>
            <path d={d + " L600 200H0Z"} fill={"url(#" + id + ")"} />
            <path
              d={d}
              fill="none"
              stroke="#f45117"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {points.map(({ label, count }, i) => (
            <Tooltip
              key={label}
              title={label + " · +" + count + " · " + values[i]}
            >
              <span
                style={{
                  left: (i * 100) / (days - 1) + "%",
                  width: 100 / days + "%",
                }}
              >
                {[0, 1, 2, 3, 4].some(
                  (k) => Math.round((k * (days - 1)) / 4) === i,
                ) && <small>{label}</small>}
              </span>
            </Tooltip>
          ))}
          <span className={s.sr}>
            {points.map((p, i) => p.label + " " + values[i]).join(", ")}
          </span>
        </div>
      )}
    </section>
  );
}
