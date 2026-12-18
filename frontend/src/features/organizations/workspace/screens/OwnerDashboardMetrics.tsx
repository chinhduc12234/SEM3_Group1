"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { Stat, StatGrid } from "@/shared/ui/StatusVisuals";
import { labelsForRoles } from "@/features/organizations/types/workspace";
import styles from "../Workspace.module.css";
import view from "./OwnerDashboardMetrics.module.css";

type Source<T> = { status: "available" | "unavailable"; data: T | null };
type Period = { from: string; to: string };
type Preset = "month" | "quarter" | "year" | "custom";
type Metrics = {
  people: { total: number; active: number; suspended: number; pendingInvitations: number; roles: { role: string; count: number }[] };
  campaigns: Source<{
    campaigns: number; events: number; stages: { stage: string; count: number }[];
    fundraisingGoal: number; estimatedExpenses: number; actualExpenses: number;
    fundingSources: { type: string; confirmed: number; expected: number }[];
    featuredCampaigns: { id: string; title: string; type: string; stage: string }[];
    pendingWork: { campaignId: string; title: string; kind: string; since: string }[]; pendingWorkCount: number;
    alerts: { campaignId: string; title: string; kind: string; dueDate: string | null }[];
  }>;
  donations: Source<{ confirmedAmount: number; confirmedTransactions: number; timeline: { date: string; amount: number; count: number }[] }>;
  volunteers: Source<{
    registrations: number; approved: number; waiting: number; registeredPeople: number;
    attendingPeople: number; attendanceDays: number; completingPeople: number; completedTasks: number;
  }>;
};

const stageLabels: Record<string, string> = {
  DRAFT: "Bản nháp", NEEDS_REVISION: "Cần bổ sung", CONCEPT_APPROVED: "Đã duyệt ý tưởng",
  PLANNING: "Lập kế hoạch", PENDING_CONCEPT_APPROVAL: "Chờ duyệt ý tưởng", PENDING_FINAL_REVIEW: "Chờ duyệt kế hoạch",
  FINAL_APPROVED: "Chờ công bố", FINAL_REJECTED: "Kế hoạch bị trả lại", PUBLISHED: "Đã công bố",
  RECRUITING: "Tuyển tình nguyện và gây quỹ", RUNNING: "Đang thực hiện", SUMMARIZING: "Đang tổng kết",
  CLOSEOUT_REVIEW: "Chờ duyệt tổng kết", CLOSED: "Đã hoàn thành", POSTPONED: "Tạm hoãn", CANCELLED: "Đã hủy",
  SUSPENDED: "Đang tạm dừng", REJECTED: "Từ chối",
};
const workLabels: Record<string, [string, string]> = {
  CONCEPT: ["Duyệt ý tưởng", "/workflow"], ASSIGNMENT: ["Phân công phụ trách", "/workflow"],
  FINAL: ["Duyệt kế hoạch cuối", "/workflow"], PUBLICATION: ["Công bố chiến dịch", "/workflow"],
  CLOSEOUT: ["Duyệt tổng kết", "/execution/summary"], EXTRA_DAY: ["Duyệt ngày bổ sung", "/workflow"],
  SCHEDULE: ["Xem yêu cầu đổi lịch", "/readiness"],
};
const alertLabels: Record<string, string> = {
  BEHIND_SCHEDULE: "Quá ngày dự kiến", OVER_BUDGET: "Vượt dự toán", MISSING_LEAD: "Thiếu người phụ trách chính",
  REVIEW_DELAY: "Yêu cầu đã chờ từ 3 ngày", DEADLINE_NEAR: "Đến hạn trong 7 ngày",
};

function presetDates(preset: Exclude<Preset, "custom">): Period {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "numeric",
  }).formatToParts(new Date());
  const year = Number(parts.find(part => part.type === "year")?.value);
  const month = Number(parts.find(part => part.type === "month")?.value) - 1;
  const first = preset === "year" ? 0 : preset === "quarter" ? Math.floor(month / 3) * 3 : month;
  const last = first + (preset === "year" ? 12 : preset === "quarter" ? 3 : 1);
  return {
    from: new Date(Date.UTC(year, first, 1)).toISOString().slice(0, 10),
    to: new Date(Date.UTC(year, last, 0)).toISOString().slice(0, 10),
  };
}

function Bars({ rows, format, empty }: { rows: { label: string; value: number }[]; format: (value: number) => string; empty: string }) {
  if (!rows.length) return <p>{empty}</p>;
  const max = Math.max(1, ...rows.map(row => row.value));
  return <ul className={view.bars}>{rows.map(row => <li key={row.label}>
    <span>{row.label}</span><strong>{format(row.value)}</strong>
    <progress value={row.value} max={max} aria-label={row.label} />
  </li>)}</ul>;
}

export default function OwnerDashboardMetrics({ id, root }: { id: string; root: string }) {
  const { locale, t } = useLocale();
  const [preset, setPreset] = useState<Preset>("month");
  const [period, setPeriod] = useState(() => presetDates("month"));
  const [draft, setDraft] = useState(period);
  const [data, setData] = useState<Metrics>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const language = locale === "en" ? "en-GB" : "vi-VN";
  const number = new Intl.NumberFormat(language);
  const money = new Intl.NumberFormat(language, { style: "currency", currency: "VND", maximumFractionDigits: 0 });
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
  const dateLabel = (value: string) => date.format(new Date(value));

  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setError("");
    const filters = new URLSearchParams({ from: period.from, to: period.to });
    api<Metrics>(`/api/organizations/${id}/workspace/owner-dashboard?${filters}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [id, period.from, period.to, revision]);

  function selectPreset(value: Preset) {
    setPreset(value);
    if (value === "custom") return;
    const range = presetDates(value);
    setPeriod(range);
    setDraft(range);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.from <= draft.to) setPeriod(draft);
  }

  const retry = () => setRevision(count => count + 1);
  const campaigns = data?.campaigns.data;
  const donations = data?.donations.data;
  const volunteers = data?.volunteers.data;
  const moneySeries = new Map<string, number>();
  const monthly = (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 > 62;
  for (const point of donations?.timeline ?? []) {
    const label = monthly ? point.date.slice(0, 7) : dateLabel(point.date);
    moneySeries.set(label, (moneySeries.get(label) ?? 0) + point.amount);
  }
  const unavailable = <p role="status">{t("Nguồn dữ liệu tạm thời không khả dụng.")}{" "}
    <button type="button" onClick={retry}>{t("Thử lại")}</button></p>;

  return <div className={view.metrics}>
    <form className={view.filters} onSubmit={apply} aria-label={t("Kỳ thống kê")}>
      <label>{t("Kỳ thống kê")}
        <select value={preset} onChange={event => selectPreset(event.target.value as Preset)}>
          <option value="month">{t("Tháng này")}</option><option value="quarter">{t("Quý này")}</option>
          <option value="year">{t("Năm nay")}</option><option value="custom">{t("Khoảng tùy chọn")}</option>
        </select>
      </label>
      {preset === "custom" && <>
        <label>{t("Từ ngày")}<input type="date" value={draft.from} max={draft.to} required
          onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
        <label>{t("Đến ngày")}<input type="date" value={draft.to} min={draft.from} required
          onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
        <button type="submit">{t("Áp dụng")}</button>
      </>}
      <span>{dateLabel(period.from)} – {dateLabel(period.to)}</span>
    </form>
    {error && <p role="alert">{error}{" "}<button type="button" onClick={retry}>{t("Thử lại")}</button></p>}
    {!data && !error && <p role="status">{t("Đang tải số liệu…")}</p>}
    {data && <>
      <section className={styles.ownerPanel}>
        <h2>{t("Nhân sự hiện tại")}</h2>
        <StatGrid label={t("Thống kê nhân sự")}>
          <Stat label={t("Tổng nhân sự")} value={number.format(data.people.total)} />
          <Stat label={t("Đang hoạt động")} value={number.format(data.people.active)} />
          <Stat label={t("Bị khóa")} value={number.format(data.people.suspended)} />
          <Stat label={t("Lời mời đang chờ")} value={number.format(data.people.pendingInvitations)} />
        </StatGrid>
        <Bars rows={data.people.roles.map(row => ({ label: t(labelsForRoles([row.role])), value: row.count }))}
          format={number.format} empty={t("Chưa có phân bố vai trò.")} />
      </section>

      <div className={view.grid}>
        <section className={styles.ownerPanel}>
          <h2>{t("Chiến dịch và sự kiện")}</h2>
          {campaigns ? <>
            <StatGrid label={t("Thống kê chiến dịch")}>
              <Stat label={t("Chiến dịch")} value={number.format(campaigns.campaigns)} />
              <Stat label={t("Sự kiện")} value={number.format(campaigns.events)} />
            </StatGrid>
            <Bars rows={campaigns.stages.map(item => ({ label: t(stageLabels[item.stage] ?? item.stage), value: item.count }))}
              format={number.format} empty={t("Chưa có chiến dịch được tạo trong kỳ.")} />
          </> : unavailable}
        </section>
        <section className={styles.ownerPanel}>
          <h2>{t("Tình nguyện viên")}</h2>
          {volunteers ? <StatGrid label={t("Thống kê tình nguyện viên")}>
            <Stat label={t("Hồ sơ đã gửi")} value={number.format(volunteers.registrations)}
              detail={`${number.format(volunteers.registeredPeople)} ${t("người đăng ký")}`} />
            <Stat label={t("Hồ sơ được chấp thuận")} value={number.format(volunteers.approved)} />
            <Stat label={t("Người đã tham gia")} value={number.format(volunteers.attendingPeople)}
              detail={`${number.format(volunteers.attendanceDays)} ${t("lượt theo ngày")}`} />
            <Stat label={t("Người hoàn thành nhiệm vụ")} value={number.format(volunteers.completingPeople)}
              detail={`${number.format(volunteers.completedTasks)} ${t("nhiệm vụ")}`} />
          </StatGrid> : unavailable}
        </section>
      </div>

      <div className={view.grid}>
        <section className={styles.ownerPanel}>
          <h2>{t("Quyên góp đã xác nhận")}</h2>
          {donations ? <>
            <StatGrid label={t("Thống kê quyên góp")}>
              <Stat label={t("Khoản tiền chưa đối soát")} value={money.format(donations.confirmedAmount)} />
              <Stat label={t("Giao dịch hợp lệ")} value={number.format(donations.confirmedTransactions)} />
            </StatGrid>
            <Bars rows={[...moneySeries].map(([label, value]) => ({ label, value }))}
              format={money.format} empty={t("Chưa có giao dịch được xác nhận trong kỳ.")} />
          </> : unavailable}
        </section>
        <section className={styles.ownerPanel}>
          <h2>{t("Ngân sách các chiến dịch trong kỳ")}</h2>
          {campaigns ? <>
            <StatGrid label={t("Thống kê ngân sách")}>
              <Stat label={t("Mục tiêu gây quỹ")} value={money.format(campaigns.fundraisingGoal)} />
              <Stat label={t("Thực chi trừ dự toán")} value={money.format(campaigns.actualExpenses - campaigns.estimatedExpenses)} />
            </StatGrid>
            <Bars rows={[{ label: t("Dự toán"), value: campaigns.estimatedExpenses },
              { label: t("Chi thực tế"), value: campaigns.actualExpenses }]} format={money.format} empty="" />
            {campaigns.fundingSources.length > 0 && <>
              <h3>{t("Nguồn vốn trong kế hoạch")}</h3>
              <ul className={view.records}>{campaigns.fundingSources.map(source => <li key={source.type}>
                <span>{source.type}</span>
                <span>{money.format(source.confirmed)} {t("đã xác nhận")} · {money.format(source.expected)} {t("dự kiến")}</span>
              </li>)}</ul>
            </>}
          </> : unavailable}
        </section>
      </div>
      {campaigns && <div className={view.grid}>
        <section className={styles.ownerPanel}>
          <h2>{t("Cảnh báo quản trị")}</h2>
          {campaigns.alerts?.length ? <ul className={view.records}>{campaigns.alerts.map(row => <li key={`${row.campaignId}-${row.kind}`}>
            <Link href={`${root}/campaigns/${row.campaignId}`}>{row.title}</Link>
            <span>{t(alertLabels[row.kind] ?? row.kind)}</span>
          </li>)}</ul> : <p>{t("Chưa có cảnh báo quản trị.")}</p>}
          <Link href={`${root}/volunteer-oversight?shortage=1`}>{t("Xem chương trình thiếu quân số")}</Link>
        </section>
        <section className={styles.ownerPanel}>
          <h2>{t("Chiến dịch cần chú ý")}</h2>
          {campaigns.featuredCampaigns.length ? <ul className={view.records}>{campaigns.featuredCampaigns.map(row => <li key={row.id}>
            <Link href={`${root}/campaigns/${row.id}`}>{row.title}</Link>
            <span>{t(stageLabels[row.stage] ?? row.stage)}</span>
          </li>)}</ul> : <p>{t("Chưa có chiến dịch cần chú ý.")}</p>}
        </section>
        <section className={styles.ownerPanel}>
          <h2>{t("Việc Owner cần xử lý")} <span>({number.format(campaigns.pendingWorkCount)})</span></h2>
          {campaigns.pendingWork.length ? <ul className={view.records}>{campaigns.pendingWork.map(row => {
            const [label, path] = workLabels[row.kind] ?? [row.kind, "/workflow"];
            return <li key={`${row.campaignId}-${row.kind}`}>
              <Link href={`${root}/campaigns/${row.campaignId}${path}`}>{row.title}</Link><span>{t(label)}</span>
            </li>;
          })}</ul> : <p>{t("Chưa có yêu cầu đang chờ.")}</p>}
          <Link href={`${root}/work`}>{t("Xem việc của tôi")}</Link>
        </section>
      </div>}
    </>}
  </div>;
}
