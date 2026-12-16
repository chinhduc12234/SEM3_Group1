"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { Stat, StatGrid, StatusPill } from "@/shared/ui/StatusVisuals";
import CampaignStage from "@/features/campaigns/management/components/CampaignStage";
import { ManagementHeader } from "@/features/campaigns/management/components/ManagementFlow";
import { useWorkspace } from "../WorkspaceContext";
import { WorkspaceEmpty, WorkspaceLoading } from "../components/WorkspaceUI";
import workspace from "../Workspace.module.css";
import styles from "./OwnerDashboardMetrics.module.css";

type Metrics = { registrations: number; approved: number; waiting: number; registeredPeople: number;
  attendingPeople: number; completingPeople: number; attendanceDays: number; completedTasks: number };
type Campaign = { id: string; title: string; stage: string; metrics: Metrics | null; groups: {
  name: string; target: number; minimumConfirmed: number; confirmed: number | null;
}[] };
type Summary = { period: { from: string; to: string }; campaignSource: string; volunteerSource: string;
  totals: Metrics | null; rates: { eligiblePeople: number; eligibleAttendees: number; attendeesWithCompletion: number } | null;
  campaigns: Campaign[] };
const initial = { from: "", to: "", campaignId: "" };

export default function OwnerVolunteersScreen() {
  const { data } = useWorkspace();
  const { t, locale } = useLocale();
  const allowed = data.roles.includes("OWNER");
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [revision, setRevision] = useState(0);
  const [missingOnly, setMissingOnly] = useState(false);
  const [result, setResult] = useState<Summary>();
  const [choices, setChoices] = useState<Campaign[]>([]);
  const [error, setError] = useState("");
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });

  useEffect(() => { setMissingOnly(new URLSearchParams(window.location.search).get("shortage") === "1"); }, []);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    setResult(undefined);
    setError("");
    api<Summary>(`/api/organizations/${data.id}/workspace/owner-volunteers?${query}`, { signal: controller.signal })
      .then(view => {
        if (controller.signal.aborted) return;
        setResult(view);
        if (!filters.campaignId && view.campaignSource === "available") setChoices(view.campaigns);
      }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [allowed, data.id, filters.campaignId, query, revision]);

  if (!allowed) return <WorkspaceEmpty title="Trang này dành cho Owner." />;
  const totals = result?.totals;
  const rates = result?.rates;
  const format = (value?: number | null) => value == null ? "—" : number.format(value);
  const ratio = (numerator?: number, denominator?: number) => numerator != null && denominator ? percent.format(numerator / denominator) : "—";
  const missing = (row: Campaign) => !["CLOSED", "CANCELLED", "CLOSEOUT_REVIEW", "SUMMARIZING"].includes(row.stage) &&
    row.groups.some(group => group.confirmed != null && group.confirmed < group.minimumConfirmed);
  const visible = result?.campaigns.filter(row => !missingOnly || missing(row));
  return <div className={styles.metrics}>
    <ManagementHeader title={t("Giám sát tình nguyện viên")} />
    <section className={workspace.workPanel}>
      <form className={styles.filters} onSubmit={event => { event.preventDefault(); setFilters(draft); setRevision(value => value + 1); }}>
        <label>{t("Từ ngày")}<input type="date" value={draft.from} required={!!draft.to} max={draft.to || undefined}
          onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
        <label>{t("Đến ngày")}<input type="date" value={draft.to} required={!!draft.from} min={draft.from || undefined}
          onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
        <label>{t("Chương trình")}<select value={draft.campaignId} onChange={event => setDraft({ ...draft, campaignId: event.target.value })}>
          <option value="">{t("Toàn tổ chức")}</option>
          {choices.map(campaign => <option value={campaign.id} key={campaign.id}>{campaign.title}</option>)}
        </select></label>
        <button type="submit">{t("Áp dụng")}</button>
      </form>
    </section>
    {!result && !error && <WorkspaceLoading>{t("Đang tải số liệu…")}</WorkspaceLoading>}
    {error && <p className="notice error" role="alert">{error} <button onClick={() => setRevision(value => value + 1)}>{t("Tải lại")}</button></p>}
    {result && <>
      {(result.volunteerSource === "unavailable" || result.campaignSource === "unavailable") &&
        <p className="notice">{t("Nguồn dữ liệu tạm thời không khả dụng.")}</p>}
      <section className={workspace.workPanel}>
        <h2>{t("Số liệu trong kỳ")}</h2>
        <StatGrid label={t("Số liệu trong kỳ")}>
          <Stat label={t("Người đăng ký")} value={format(totals?.registeredPeople)} />
          <Stat label={t("Hồ sơ đăng ký")} value={format(totals?.registrations)} />
          <Stat label={t("Hồ sơ được chấp thuận")} value={format(totals?.approved)} />
          <Stat label={t("Hồ sơ đang chờ")} value={format(totals?.waiting)} />
          <Stat label={t("Người đã tham gia")} value={format(totals?.attendingPeople)} />
          <Stat label={t("Người hoàn thành nhiệm vụ")} value={format(totals?.completingPeople)} />
          <Stat label={t("Tỷ lệ tham gia")} value={ratio(rates?.eligibleAttendees, rates?.eligiblePeople)} />
          <Stat label={t("Tỷ lệ hoàn thành")} value={ratio(rates?.attendeesWithCompletion, totals?.attendingPeople)} />
        </StatGrid>
        <p>{t("Tỷ lệ tham gia tính trên người có hồ sơ được chấp thuận trong kỳ. Tỷ lệ hoàn thành tính trên người đã tham gia trong kỳ.")}</p>
      </section>
      {result.campaignSource === "available" && <section className={workspace.workPanel}>
        <h2>{t("Theo chương trình")}</h2>
        <label><input type="checkbox" checked={missingOnly} disabled={result.volunteerSource === "unavailable"}
          onChange={event => setMissingOnly(event.target.checked)} /> {t("Chỉ hiện chương trình thiếu quân số tối thiểu")}</label>
        {!visible?.length && <WorkspaceEmpty compact title="Không có chương trình phù hợp." />}
        {visible?.map(campaign => <details key={campaign.id}>
          <summary>{campaign.title} <CampaignStage status={campaign.stage} />{" "}
            {missing(campaign) && <StatusPill tone="warning">{t("Thiếu quân số")}</StatusPill>}
          </summary>
          <p>{t("Hồ sơ đăng ký")} {format(campaign.metrics?.registrations)} · {t("Người đã tham gia")} {format(campaign.metrics?.attendingPeople)} ·
            {" "}{t("Người hoàn thành nhiệm vụ")} {format(campaign.metrics?.completingPeople)}</p>
          {!!campaign.groups.length && <ul className={styles.records}>{campaign.groups.map((group, index) =>
            <li key={index}><strong>{group.name}</strong><span>{t("Đã xác nhận")} {format(group.confirmed)} · {t("Tối thiểu")} {format(group.minimumConfirmed)}
              {" "}· {t("Chỉ tiêu")} {format(group.target)}</span></li>)}</ul>}
          <Link href={`/organizations/${data.id}/manage/campaigns/${campaign.id}`}>{t("Mở hồ sơ")}</Link>
        </details>)}
      </section>}
    </>}
  </div>;
}
