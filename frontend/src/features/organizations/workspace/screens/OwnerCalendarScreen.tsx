"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ManagementHeader } from "@/features/campaigns/management/components/ManagementFlow";
import { useWorkspace } from "../WorkspaceContext";
import { WorkspaceEmpty, WorkspaceLoading } from "../components/WorkspaceUI";
import workspace from "../Workspace.module.css";
import styles from "./OwnerDashboardMetrics.module.css";

const labels: Record<string, string> = {
  CAMPAIGN_START: "Ngày bắt đầu dự kiến", CAMPAIGN_END: "Ngày kết thúc dự kiến", ACTIVITY: "Hoạt động",
  SUBMIT: "Gửi ý tưởng", APPROVE: "Duyệt ý tưởng", FINAL_SUBMIT: "Gửi kế hoạch cuối",
  FINAL_APPROVE: "Duyệt kế hoạch cuối", PUBLISH: "Công bố chiến dịch", LAUNCH_STARTED: "Bắt đầu chương trình",
  CLOSEOUT_SUBMITTED: "Gửi báo cáo tổng kết", CLOSEOUT_APPROVED: "Duyệt tổng kết", CAMPAIGN_LIFECYCLE: "Đổi trạng thái chiến dịch",
};
type Mode = "day" | "week" | "month";
type Entry = { id: string; campaignId: string; campaignTitle: string; title: string; kind: string; date: string; time: string | null;
  timezone: string | null; status: string | null };
const activityStates: Record<string, string> = { COMPLETED: "Hoàn thành", CANCELLED: "Đã hủy",
  SUSPENDED: "Đang tạm dừng", IN_PROGRESS: "Đang thực hiện" };

function iso(date: Date) { return date.toISOString().slice(0, 10); }
function today() { return iso(new Date(Date.now() + 7 * 3_600_000)); }
function range(mode: Mode, value: string) {
  const anchor = new Date(value + "T00:00:00Z");
  if (mode === "day") return { from: value, to: value };
  if (mode === "month") {
    const year = anchor.getUTCFullYear();
    const month = anchor.getUTCMonth();
    return { from: iso(new Date(Date.UTC(year, month, 1))), to: iso(new Date(Date.UTC(year, month + 1, 0))) };
  }
  anchor.setUTCDate(anchor.getUTCDate() - (anchor.getUTCDay() + 6) % 7);
  const end = new Date(anchor);
  end.setUTCDate(end.getUTCDate() + 6);
  return { from: iso(anchor), to: iso(end) };
}

export default function OwnerCalendarScreen() {
  const { data } = useWorkspace();
  const { t, locale } = useLocale();
  const owner = data.roles.includes("OWNER");
  const [date, setDate] = useState(today);
  const [mode, setMode] = useState<Mode>("week");
  const [campaignId, setCampaignId] = useState("");
  const [campaigns, setCampaigns] = useState<PageResult<{ id: string; title: string }>>();
  const [campaignError, setCampaignError] = useState("");
  const [search, setSearch] = useState("");
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const period = useMemo(() => range(mode, date), [mode, date]);
  const display = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "Asia/Ho_Chi_Minh" });
  const localDate = (day: string) => display.format(new Date(day + "T00:00:00+07:00"));

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setCampaignError("");
      const params = new URLSearchParams({ search, pageSize: "30" });
      api<PageResult<{ id: string; title: string }>>(`/api/campaigns/organization/${data.id}?${params}`, { signal: controller.signal })
        .then(value => { if (!controller.signal.aborted) setCampaigns(value); })
        .catch(failure => { if (!controller.signal.aborted) setCampaignError(failure.message); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [owner, data.id, search]);

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const params = new URLSearchParams(period);
    if (campaignId) params.set("campaignId", campaignId);
    setError("");
    setEntries(undefined);
    api<{ entries: Entry[] }>(`/api/campaigns/organization/${data.id}/owner-calendar?${params}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setEntries(value.entries); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [owner, data.id, campaignId, period, revision]);

  if (!owner) return <WorkspaceEmpty title="Trang này dành cho Owner." />;
  function shift(direction: number) {
    const anchor = new Date(period.from + "T00:00:00Z");
    if (mode === "month") anchor.setUTCMonth(anchor.getUTCMonth() + direction);
    else anchor.setUTCDate(anchor.getUTCDate() + direction * (mode === "week" ? 7 : 1));
    setDate(iso(anchor));
  }
  const byDate = new Map<string, Entry[]>();
  for (const entry of entries ?? []) {
    const values = byDate.get(entry.date);
    if (values) values.push(entry);
    else byDate.set(entry.date, [entry]);
  }
  return <div className={styles.metrics}>
    <ManagementHeader title={t("Lịch hoạt động tổ chức")} />
    <section className={workspace.workPanel}>
      <div className={styles.filters}>
        <label>{t("Chế độ xem")}<select value={mode} onChange={event => setMode(event.target.value as Mode)}>
          <option value="day">{t("Ngày")}</option><option value="week">{t("Tuần")}</option><option value="month">{t("Tháng")}</option>
        </select></label>
        <label>{t("Chọn ngày")}<input type="date" value={date} onChange={event => { if (event.target.value) setDate(event.target.value); }} /></label>
        <label>{t("Tìm chiến dịch")}<input type="search" maxLength={200} value={search}
          onChange={event => { setSearch(event.target.value); setCampaignId(""); }} /></label>
        <label>{t("Chương trình")}<select value={campaignId} onChange={event => setCampaignId(event.target.value)}>
          <option value="">{t("Toàn tổ chức")}</option>
          {campaigns?.items.map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}
        </select></label>
      </div>
      {campaignError && <p className="notice error" role="alert">{t(campaignError)}</p>}
      {campaigns && campaigns.totalCount > campaigns.pageSize && <p>{t("Nhập tên để tìm thêm chiến dịch.")}</p>}
      <div className={styles.filters}>
        <button className="secondary" onClick={() => shift(-1)}>{t("Kỳ trước")}</button>
        <button className="secondary" onClick={() => setDate(today())}>{t("Hôm nay")}</button>
        <button className="secondary" onClick={() => shift(1)}>{t("Kỳ sau")}</button>
      </div>
      <p role="status">{localDate(period.from)}{period.from !== period.to && ` – ${localDate(period.to)}`}</p>
    </section>
    {error && <p className="notice error" role="alert">{t(error)} <button onClick={() => setRevision(value => value + 1)}>{t("Tải lại")}</button></p>}
    {!entries && !error && <WorkspaceLoading>{t("Đang tải lịch hoạt động…")}</WorkspaceLoading>}
    {entries?.length === 0 && <WorkspaceEmpty title="Chưa có hoạt động hoặc mốc trong kỳ." />}
    {[...byDate].map(([day, items]) => <section key={day} className={workspace.workPanel}>
      <h2>{localDate(day)}</h2><ul className={styles.records}>{items.map(item => {
        const detail = `/organizations/${data.id}/manage/campaigns/${item.campaignId}`;
        const path = item.kind === "ACTIVITY" ? "?tab=operations"
          : item.kind.startsWith("CLOSEOUT_") ? "/execution/summary" : "";
        return <li key={`${item.id}-${item.kind}`}><div><Link href={detail + path}>{item.title}</Link>
          {item.kind === "ACTIVITY" && <small> · {item.campaignTitle}</small>}</div>
          <span>{t(labels[item.kind] ?? item.kind)} {item.time && `· ${item.time.slice(0, 5)}`}
            {item.status && activityStates[item.status] && ` · ${t(activityStates[item.status])}`}
            {item.timezone && item.timezone !== "Asia/Ho_Chi_Minh" && ` (${item.timezone})`}</span>
        </li>;
      })}</ul>
    </section>)}
  </div>;
}
