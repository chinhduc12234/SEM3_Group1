"use client";

import { useEffect, useRef } from "react";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import type { Offer } from "./VolunteerActivityData";
import { confirmedGroupSchedules, type VolunteerScheduleOpenings, type VolunteerSchedulePin } from "./volunteerScheduleData";
import styles from "./VolunteerSchedule.module.css";

function mapUrl(location: string, pin?: VolunteerSchedulePin | null) {
  if (pin) {
    const { latitude, longitude } = pin;
    const url = new URL("https://www.openstreetmap.org/");
    url.search = new URLSearchParams({ mlat: String(latitude), mlon: String(longitude) }).toString();
    url.hash = `map=17/${latitude}/${longitude}`;
    return url.href;
  }
  if (!location.trim()) return null;
  const url = new URL("https://www.openstreetmap.org/search");
  url.searchParams.set("query", location);
  return url.href;
}

export default function VolunteerSchedule({ status, offers, openings, error, onRetry }: {
  status: string; offers: readonly Offer[]; openings?: VolunteerScheduleOpenings; error: boolean; onRetry: () => void;
}) {
  const { locale, t } = useLocale();
  const schedule = useRef<HTMLElement>(null);
  const confirmed = status === "APPROVED" && offers.some((offer) => offer.status === "CONFIRMED");
  const groups = openings ? confirmedGroupSchedules(status, offers, openings) : [];
  const date = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "full", timeZone: "UTC" });
  const count = new Intl.NumberFormat(locale);

  useEffect(() => {
    function openFromHash() {
      const hash = window.location.hash;
      const root = schedule.current;
      if (!root) return;
      if (hash === "#my-schedule") {
        root.scrollIntoView({ block: "start" });
        root.focus({ preventScroll: true });
        return;
      }
      if (!openings) return;
      const date = /^#schedule-(\d{4}-\d{2}-\d{2})$/.exec(hash)?.[1];
      if (date) {
        const days = [...root.querySelectorAll<HTMLDetailsElement>("details[data-schedule-date]")].filter(
          (day) => day.dataset.scheduleDate === date);
        days.forEach((day) => { day.open = true; });
        const target = days[0]?.querySelector("summary") ?? root;
        target.scrollIntoView({ block: "start" });
        target.focus({ preventScroll: true });
        return;
      }
      const id = /^#activity-([0-9a-f-]{36})$/i.exec(hash)?.[1];
      if (!id) return;
      const activity = [...root.querySelectorAll<HTMLElement>("[data-schedule-activity]")].find(
        (item) => item.dataset.scheduleActivity?.toLowerCase() === id.toLowerCase());
      const day = activity?.closest("details");
      if (day) day.open = true;
      const target = activity ?? root;
      target.scrollIntoView({ block: "start" });
      target.focus({ preventScroll: true });
    }

    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, [openings]);

  return <section className={styles.schedule} id="my-schedule" ref={schedule} tabIndex={-1} aria-labelledby="my-schedule-title">
    <header className={styles.heading}>
      <div><h2 id="my-schedule-title">{t("Lịch hoạt động của nhóm")}</h2>
        {confirmed && <p>{t("Mở từng ngày để xem giờ và địa điểm của các hoạt động bạn đã xác nhận.")}</p>}
      </div>
      {confirmed && <StatusPill tone="positive">{t("Đã xác nhận ca")}</StatusPill>}
    </header>
    {!confirmed && <p className={styles.empty}>{t("Lịch nhóm sẽ hiển thị sau khi ca tình nguyện được xác nhận.")}</p>}
    {confirmed && !openings && !error && <p role="status" className={styles.empty}>{t("Đang tải lịch nhóm…")}</p>}
    {confirmed && error && <div role="alert" className={styles.empty}>
      <p>{t("Chưa tải được lịch nhóm.")}</p><button type="button" className="secondary" onClick={onRetry}>{t("Tải lại")}</button>
    </div>}
    {confirmed && openings && !groups.length && <p className={styles.empty}>{t("Chưa có lịch công khai cho ca bạn đã xác nhận.")}</p>}
    {groups.map(({ group, days }) => <section className={styles.group} key={group.id}>
      <header>
        <h3>{group.name}</h3>
        {group.teamName && <p>{group.teamName}</p>}
        {group.teamLeaderName && <p><span>{t("Người phụ trách")}</span> · {group.teamLeaderName}</p>}
      </header>
      {!days.length && <p className={styles.empty}>{t("Nhóm chưa có lịch hoạt động chi tiết.")}</p>}
      <div className={styles.days}>{days.map((day, index) => {
        const location = day.location || openings?.location || "";
        const dayMap = !openings?.online && day.mapPin ? mapUrl(location, day.mapPin) : null;
        return <details className={styles.day} key={day.id} data-schedule-date={day.date} open={index === 0 ? true : undefined}>
          <summary>
            <span className={styles.dayTitle}>
              {day.date && <time dateTime={day.date}>{date.format(new Date(`${day.date}T00:00:00Z`))}</time>}
              <strong data-public-translation={day.title ? "" : undefined}>{day.title || t("Lịch trong ngày")}</strong>
            </span>
            <span className={styles.total}>{count.format(day.activities.length)} {t("hoạt động")}</span>
          </summary>
          <div className={styles.dayBody}>
            {day.objective && <p className={styles.objective} data-public-translation="">{day.objective}</p>}
            {dayMap && <a className={styles.mapLink} href={dayMap} target="_blank" rel="noopener noreferrer">{t("Mở bản đồ điểm hẹn trong ngày")}</a>}
            {!day.activities.length && <p className={styles.empty}>{t("Chưa công bố hoạt động chi tiết cho ngày này.")}</p>}
            <ol className={styles.activities}>{day.activities.map((activity) => {
              const activityLocation = activity.location || location;
              const time = [activity.start, activity.end].filter(Boolean).map((value) => value?.slice(0, 5)).join(" – ");
              const directions = !openings?.online && !activity.cancelled
                ? mapUrl(activityLocation, activityLocation.trim() === day.location.trim() ? day.mapPin : null) : null;
              return <li key={activity.id} className={styles.activity} data-schedule-activity={activity.id}
                data-cancelled={activity.cancelled || undefined} tabIndex={-1}>
                <span className={styles.time}>{time || t("Chưa chốt giờ")}</span>
                <div className={styles.activityInfo}>
                  <div className={styles.activityHeading}>
                    <h4 data-public-translation="">{activity.title}</h4>
                    {activity.cancelled ? <StatusPill tone="danger">{t("Đã hủy")}</StatusPill> :
                      activity.scheduleChanged && <StatusPill tone="warning">{t("Đã thay đổi lịch")}</StatusPill>}
                  </div>
                  <p>{openings?.online ? t("Trực tuyến") : activityLocation || t("Chưa chốt địa điểm")}</p>
                  {directions && <a className={styles.mapLink} href={directions} target="_blank" rel="noopener noreferrer">{t("Mở bản đồ")}</a>}
                </div>
              </li>;
            })}</ol>
          </div>
        </details>;
      })}</div>
    </section>)}
  </section>;
}
