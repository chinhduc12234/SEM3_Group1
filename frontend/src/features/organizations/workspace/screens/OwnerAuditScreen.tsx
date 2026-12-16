"use client";

import { useEffect, useState } from "react";
import { api, apiBlob } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ManagementHeader } from "@/features/campaigns/management/components/ManagementFlow";
import { useWorkspace } from "../WorkspaceContext";
import { WorkspaceEmpty, WorkspaceLoading } from "../components/WorkspaceUI";
import workspace from "../Workspace.module.css";
import styles from "./OwnerDashboardMetrics.module.css";

type Entry = { id: string; actorId: string; actorName: string | null; campaignId: string | null;
  campaignTitle: string | null; action: string; at: string };
type Results = PageResult<Entry> & { complete: boolean; maxRows: number };
const initial = { from: "", to: "", search: "", action: "" };

export default function OwnerAuditScreen({ actions }: { actions: Record<string, string> }) {
  const { data } = useWorkspace();
  const { t, locale } = useLocale();
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [actor, setActor] = useState<{ id: string; name: string | null }>();
  const [campaign, setCampaign] = useState<{ id: string; title: string | null }>();
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Results>();
  const [error, setError] = useState("");
  const [exportError, setExportError] = useState("");
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);
  const filterQuery = new URLSearchParams(Object.entries({ ...filters, actorId: actor?.id ?? "", campaignId: campaign?.id ?? "" })
    .filter(([, value]) => value)).toString();
  const endpoint = `/api/organizations/${data.id}/workspace/owner-audit`;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    setError("");
    api<Results>(`${endpoint}?page=${page}&${filterQuery}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setResult(value); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [endpoint, filterQuery, page, revision]);

  async function download() {
    setExporting(true);
    setExportError("");
    try {
      const blob = await apiBlob(`${endpoint}/export?${filterQuery}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "give-aid-audit.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (failure) { setExportError((failure as Error).message); }
    finally { setExporting(false); }
  }

  return <div className={styles.metrics}>
    <ManagementHeader title={t("Nhật ký hoạt động")} />
    <section className={workspace.workPanel}>
      <form className={styles.filters} onSubmit={event => { event.preventDefault(); setFilters(draft); setPage(1); }}>
        <label>{t("Tên chiến dịch hoặc mã hành động")}<input type="search" maxLength={200} value={draft.search}
          onChange={event => setDraft({ ...draft, search: event.target.value })} /></label>
        <label>{t("Mã hành động")}<input maxLength={100} value={draft.action}
          onChange={event => setDraft({ ...draft, action: event.target.value.toUpperCase() })} /></label>
        <label>{t("Từ ngày")}<input type="date" value={draft.from} required={!!draft.to} max={draft.to || undefined}
          onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
        <label>{t("Đến ngày")}<input type="date" value={draft.to} required={!!draft.from} min={draft.from || undefined}
          onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
        <button type="submit">{t("Tìm kiếm")}</button>
        <button className="secondary" type="button" disabled={!result?.complete || exporting || result.totalCount > result.maxRows}
          onClick={() => void download()}>{t("Xuất CSV")}</button>
      </form>
      <div className={styles.filters}>
        {actor && <button className="secondary" onClick={() => { setActor(undefined); setPage(1); }}>
          {t("Bỏ lọc người thực hiện")} · {actor.name ?? actor.id}
        </button>}
        {campaign && <button className="secondary" onClick={() => { setCampaign(undefined); setPage(1); }}>
          {t("Bỏ lọc chiến dịch")} · {campaign.title}
        </button>}
      </div>
      {error && <p role="alert" className="notice error">{t(error)} <button onClick={() => setRevision(value => value + 1)}>{t("Tải lại")}</button></p>}
      {exportError && <p role="alert" className="notice error">{t(exportError)}</p>}
      {!result && !error && <WorkspaceLoading>{t("Đang tải nhật ký…")}</WorkspaceLoading>}
      {result && !result.complete && <p className="notice">{t("Nguồn nhật ký chiến dịch tạm thời không khả dụng.")}</p>}
      {result && result.totalCount > result.maxRows && <p>{t("Thu hẹp bộ lọc để xem hoặc xuất các bản ghi cũ hơn.")}</p>}
      {result?.items.length === 0 && <WorkspaceEmpty compact title="Chưa có hoạt động quản trị." />}
      {!!result?.items.length && <ul className={styles.records}>{result.items.map(item => <li key={item.id}>
        <div><strong>{actions[item.action] ? t(actions[item.action]) : item.action}</strong>
          <br /><time dateTime={item.at}>{date.format(new Date(item.at))}</time></div>
        <div className={styles.filters}>
          <button className="secondary" title={t("Lọc theo người này")} onClick={() => {
            setActor({ id: item.actorId, name: item.actorName }); setPage(1);
          }}>{item.actorName ?? t("Tài khoản không còn tồn tại")}</button>
          {item.campaignId && <button className="secondary" title={t("Lọc theo chiến dịch này")} onClick={() => {
            setCampaign({ id: item.campaignId!, title: item.campaignTitle }); setPage(1);
          }}>{item.campaignTitle}</button>}
        </div>
      </li>)}</ul>}
      {result && result.totalCount > result.pageSize && <nav className={workspace.workPagination} aria-label={t("Phân trang nhật ký")}>
        <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>{t("Trang trước")}</button>
        <span>{t("Trang")} {page}</span>
        <button className="secondary" disabled={page * result.pageSize >= Math.min(result.totalCount, result.maxRows)}
          onClick={() => setPage(page + 1)}>{t("Trang sau")}</button>
      </nav>}
    </section>
  </div>;
}
