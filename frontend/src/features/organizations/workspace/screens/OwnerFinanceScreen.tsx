"use client";

import { DashboardHeading } from "@/shared/dashboard/DashboardUI";

import { useEffect, useState } from "react";
import { api, apiBlob } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { Stat, StatGrid } from "@/shared/ui/StatusVisuals";
import CampaignStage from "@/features/campaigns/management/components/CampaignStage";
import { useWorkspace } from "../WorkspaceContext";
import workspace from "../Workspace.module.css";
import styles from "./OwnerDashboardMetrics.module.css";

type Campaign = {
  id: string; title: string; stage: string; goal: number;
  costs: { name: string; estimated: number; actual: number; unplanned: boolean }[];
  targets: { id: string; name: string; category: string; unit: string | null }[];
};
type Finance = {
  period: { from: string; to: string };
  campaigns: { data: Campaign[] | null };
  donations: { data: {
    contributions: { campaignId: string; budgetItemId: string; amount: number; count: number }[];
    stock: { campaignId: string; budgetItemId: string; received: number; handedOver: number }[];
  } | null };
};
const initial = { from: "", to: "", campaignId: "", stage: "" };

export default function OwnerFinanceScreen() {
  const { data: org } = useWorkspace();
  const { locale, t } = useLocale();
  const owner = org.roles.includes("OWNER");
  const endpoint = `/api/organizations/${org.id}/workspace/owner-finance`;
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [result, setResult] = useState<Finance>();
  const [choices, setChoices] = useState<Campaign[]>([]);
  const [kind, setKind] = useState("all");
  const [category, setCategory] = useState("");
  const [error, setError] = useState("");
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [revision, setRevision] = useState(0);
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== "")).toString();

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    setResult(undefined);
    setError("");
    api<Finance>(`${endpoint}?${query}`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setResult(data);
        if (!filters.campaignId && !filters.stage && data.campaigns.data) setChoices(data.campaigns.data);
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [endpoint, owner, query, filters.campaignId, filters.stage, revision]);

  async function download() {
    setExportError("");
    setExporting(true);
    try {
      const file = await apiBlob(`${endpoint}/export?${query}`);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "give-aid-owner-finance.csv";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (failure) {
      setExportError(failure instanceof Error ? failure.message : t("Chưa tải được báo cáo."));
    } finally {
      setExporting(false);
    }
  }

  if (!owner) return <p role="alert">{t("Vai trò hiện tại không được xem trang giám sát tài chính.")}</p>;

  const reports = result?.campaigns.data;
  const donations = result?.donations.data;
  const number = new Intl.NumberFormat(locale === "en" ? "en-GB" : "vi-VN");
  const money = new Intl.NumberFormat(locale === "en" ? "en-GB" : "vi-VN", { style: "currency", currency: "VND" });
  const stages = [...new Set(choices.map(item => item.stage))];
  const categories = [...new Set((reports ?? []).flatMap(row => row.targets.filter(target => target.unit).map(target => target.category)))];
  const retry = () => setRevision(value => value + 1);
  const estimated = reports?.flatMap(row => row.costs).reduce((sum, cost) => sum + cost.estimated, 0);
  const actual = reports?.flatMap(row => row.costs).reduce((sum, cost) => sum + cost.actual, 0);

  return <div className={styles.metrics}>
    <DashboardHeading title={t("Giám sát tài chính")} />
    <form className={styles.filters} onSubmit={event => { event.preventDefault(); setFilters(draft); }}>
      <label>{t("Từ ngày")}<input type="date" value={draft.from} max={draft.to || undefined} required={!!draft.to}
        onChange={event => setDraft({ ...draft, from: event.target.value, campaignId: "" })} /></label>
      <label>{t("Đến ngày")}<input type="date" value={draft.to} min={draft.from || undefined} required={!!draft.from}
        onChange={event => setDraft({ ...draft, to: event.target.value, campaignId: "" })} /></label>
      <label>{t("Chiến dịch")}<select value={draft.campaignId} onChange={event => setDraft({ ...draft, campaignId: event.target.value })}>
        <option value="">{t("Tất cả")}</option>{choices.map(row => <option value={row.id} key={row.id}>{row.title}</option>)}
      </select></label>
      <label>{t("Trạng thái")}<select value={draft.stage} onChange={event => setDraft({ ...draft, stage: event.target.value })}>
        <option value="">{t("Tất cả")}</option>{stages.map(stage => <option key={stage}>{stage}</option>)}
      </select></label>
      <button type="submit">{t("Áp dụng")}</button>
    </form>
    {result && <p>{t("Kỳ báo cáo")} {result.period.from} – {result.period.to}</p>}
    <p>{t("Thu theo ngày xác nhận. Dự toán và thực chi lấy từ hồ sơ chiến dịch. Tồn hiện vật tính đến hiện tại.")}</p>
    {error && <p role="alert">{error} <button type="button" onClick={retry}>{t("Thử lại")}</button></p>}
    {!result && !error && <p role="status">{t("Đang tải số liệu…")}</p>}
    {result && <>
      {(!reports || !donations) && <p role="status">{t("Nguồn dữ liệu tạm thời không khả dụng.")}{" "}
        <button type="button" onClick={retry}>{t("Thử lại")}</button></p>}
      {reports && donations && <div className="actions">
        <button type="button" disabled={exporting} onClick={() => void download()}>{t("Xuất CSV tổng hợp")}</button>
        {exportError && <p role="alert">{exportError}</p>}
      </div>}
      <StatGrid label={t("Thống kê ngân sách")}>
        <Stat label={t("Dự toán")} value={estimated === undefined ? "—" : money.format(estimated)} />
        <Stat label={t("Chi thực tế")} value={actual === undefined ? "—" : money.format(actual)} />
        <Stat label={t("Khoản tiền chưa đối soát")} value={donations ? money.format(donations.contributions.reduce((sum, item) => sum + item.amount, 0)) : "—"} />
      </StatGrid>
      <div className={styles.filters}>
        <label>{t("Loại số liệu")}<select value={kind} onChange={event => setKind(event.target.value)}>
          <option value="all">{t("Tất cả")}</option><option value="income">{t("Quyên góp")}</option>
          <option value="cost">{t("Chi phí")}</option><option value="unplanned">{t("Chi phát sinh")}</option>
          <option value="stock">{t("Hiện vật")}</option>
        </select></label>
        {(kind === "all" || kind === "stock") && <label>{t("Loại hiện vật")}<select value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">{t("Tất cả")}</option>{categories.map(value => <option key={value}>{value}</option>)}
        </select></label>}
      </div>
      {reports?.length === 0 && <p>{t("Chưa có chiến dịch trong kỳ.")}</p>}
      {reports?.map(row => {
        const contribution = donations?.contributions.filter(item => item.campaignId === row.id);
        const stock = donations?.stock.filter(item => item.campaignId === row.id &&
          (!category || row.targets.some(target => target.id === item.budgetItemId && target.category === category)));
        const costs = row.costs.filter(item => kind !== "unplanned" || item.unplanned);
        const variance = row.costs.reduce((sum, item) => sum + item.actual - item.estimated, 0);
        const titleFor = (id: string) => row.targets.find(target => target.id === id)?.name ?? id;
        return <section className={workspace.ownerPanel} key={row.id}>
          <h2>{row.title}</h2>
          <CampaignStage status={row.stage} managementStage={row.stage} />
          {variance > 0 && <p>{t("Vượt dự toán")} {money.format(variance)}</p>}
          {(kind === "all" || kind === "income") && <>
            <p>{t("Mục tiêu gây quỹ")} {money.format(row.goal)}</p>
            {contribution && (contribution.length ? <ul className={styles.records}>{contribution.map(item => <li key={item.budgetItemId}>
              <span>{titleFor(item.budgetItemId)}</span><span>{money.format(item.amount)} · {number.format(item.count)} {t("giao dịch")}</span>
            </li>)}</ul> : <p>{t("Chưa có giao dịch được xác nhận trong kỳ.")}</p>)}
          </>}
          {(kind === "all" || kind === "cost" || kind === "unplanned") && <>
            <h3>{t("Chi phí")}</h3>
            {costs.length ? <ul className={styles.records}>{costs.map((item, index) => <li key={index}>
              <span>{item.name} {item.unplanned && `· ${t("Chi phát sinh")}`}</span>
              <span>{t("Dự toán")} {money.format(item.estimated)} · {t("Chi thực tế")} {money.format(item.actual)}</span>
            </li>)}</ul> : <p>{t("Chưa có khoản chi.")}</p>}
          </>}
          {(kind === "all" || kind === "stock") && stock && <>
            <h3>{t("Hiện vật")}</h3>
            {stock.map(item => <div key={item.budgetItemId}>
              <strong>{titleFor(item.budgetItemId)}</strong>
              <p>{t("Đã nhận")} {number.format(item.received)} · {t("Đã bàn giao")} {number.format(item.handedOver)}
                {" · "}{t("Tồn")} {number.format(item.received - item.handedOver)} {row.targets.find(target => target.id === item.budgetItemId)?.unit}</p>
            </div>)}
            {!stock.length && <p>{t("Chưa có hiện vật được tiếp nhận.")}</p>}
          </>}
        </section>;
      })}
    </>}
  </div>;
}
