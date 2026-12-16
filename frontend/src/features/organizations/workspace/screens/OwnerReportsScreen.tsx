"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, apiBlob } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ManagementHeader } from "@/features/campaigns/management/components/ManagementFlow";
import { useWorkspace } from "../WorkspaceContext";
import { WorkspaceEmpty, WorkspaceLoading } from "../components/WorkspaceUI";
import workspace from "../Workspace.module.css";
import styles from "./OwnerReportsScreen.module.css";

const kinds = {
  overview: "Tổng quan tổ chức", campaigns: "Chiến dịch và sự kiện", finance: "Tài chính",
  volunteers: "Tình nguyện viên", personnel: "Nhân sự", inventory: "Hiện vật", operations: "Vận hành", closeout: "Tổng kết chiến dịch",
};
type Report = { organization: string; title: string; period: { from: string; to: string }; generatedAt: string; creator: string;
  sources: { name: string; status: string }[]; columns: string[]; rows: (string | number | null)[][] };
type Campaign = { id: string; title: string };
const initial = { kind: "overview", from: "", to: "", campaignId: "" };

export default function OwnerReportsScreen() {
  const { data } = useWorkspace();
  const { locale, t } = useLocale();
  const owner = data.roles.includes("OWNER");
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [result, setResult] = useState<Report>();
  const [search, setSearch] = useState("");
  const [choices, setChoices] = useState<PageResult<Campaign>>();
  const [choice, setChoice] = useState<Campaign>();
  const [choiceError, setChoiceError] = useState("");
  const [error, setError] = useState("");
  const [exportError, setExportError] = useState("");
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);
  const endpoint = `/api/organizations/${data.id}/workspace/owner-reports`;
  const query = new URLSearchParams(Object.entries({ ...filters, language: locale === "en" ? "en" : "vi" })
    .filter(([, value]) => value !== "")).toString();

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    setResult(undefined);
    setError("");
    api<Report>(`${endpoint}?${query}`, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setResult(value);
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [owner, endpoint, query, revision]);

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const debounce = setTimeout(() => {
      setChoiceError("");
      const criteria = new URLSearchParams({ pageSize: "30", search: search.trim() });
      api<PageResult<Campaign>>(`/api/campaigns/organization/${data.id}?${criteria}`, { signal: controller.signal })
        .then(list => { if (!controller.signal.aborted) setChoices(list); })
        .catch(failure => { if (!controller.signal.aborted) setChoiceError(failure.message); });
    }, 200);
    return () => { clearTimeout(debounce); controller.abort(); };
  }, [data.id, owner, search]);

  async function download(format: "csv" | "xlsx") {
    setExportError("");
    setExporting(true);
    try {
      const file = await apiBlob(`${endpoint}/export?${query}&format=${format}`);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `give-aid-${filters.kind}-${result?.period.from}-${result?.period.to}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (failure) { setExportError((failure as Error).message); }
    finally { setExporting(false); }
  }

  if (!owner) return <WorkspaceEmpty title="Trang này dành cho Owner." />;
  const missing = result?.sources.some(source => source.status === "unavailable");
  const availableChoices = choices?.items ?? [];
  const options = choice && !availableChoices.some(candidate => candidate.id === choice.id) ? [choice, ...availableChoices] : availableChoices;
  return <div className={styles.screen}>
    <ManagementHeader title={t("Trung tâm báo cáo")} />
    <section className={workspace.workPanel}>
      <form className={styles.filters} onSubmit={event => { event.preventDefault(); setFilters(draft); setRevision(value => value + 1); }}>
        <label>{t("Loại báo cáo")}<select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value })}>
          {Object.entries(kinds).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
        </select></label>
        <label>{t("Từ ngày")}<input type="date" required={!!draft.to} value={draft.from} max={draft.to || undefined}
          onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
        <label>{t("Đến ngày")}<input type="date" required={!!draft.from} value={draft.to} min={draft.from || undefined}
          onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
        <label>{t("Tìm chiến dịch")}<input type="search" maxLength={200} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label>{t("Phạm vi")}<select value={draft.campaignId} onChange={event => {
          setChoice(options.find(item => item.id === event.target.value));
          setDraft({ ...draft, campaignId: event.target.value });
        }}>
          <option value="">{t("Toàn tổ chức")}</option>
          {options.map(campaign => <option translate="no" key={campaign.id} value={campaign.id}>{campaign.title}</option>)}
        </select></label>
        <button type="submit">{t("Xem báo cáo")}</button>
      </form>
      {choiceError && <p className="notice error" role="alert">{t(choiceError)}</p>}
      {choices && choices.totalCount > choices.pageSize && <p>{t("Nhập tên để tìm thêm chiến dịch.")}</p>}
    </section>
    {error && <p className="notice error" role="alert">{t(error)} <button onClick={() => setRevision(value => value + 1)}>{t("Tải lại")}</button></p>}
    {!error && !result && <WorkspaceLoading>{t("Đang tải báo cáo…")}</WorkspaceLoading>}
    {result && <>
      <div className={styles.exports} aria-label={t("Xuất báo cáo")}>
        <button className="secondary" disabled={exporting || missing} onClick={() => void download("csv")}>{t("Xuất CSV")}</button>
        <button className="secondary" disabled={exporting || missing} onClick={() => void download("xlsx")}>{t("Xuất Excel")}</button>
        <button className="secondary" disabled={missing} onClick={() => window.print()}>{t("In hoặc lưu PDF")}</button>
      </div>
      {missing && <p className="notice">{t("Một số nguồn dữ liệu hiện không khả dụng. Vui lòng thử lại trước khi xuất.")}</p>}
      {exportError && <p className="notice error" role="alert">{t(exportError)}</p>}
      <div className={workspace.workPanel}><ReportContent report={result} kind={filters.kind} /></div>
      {createPortal(<div className={styles.printRoot}>
        <style media="print">{reportPageStyle}</style>
        <ReportContent report={result} kind={filters.kind} />
      </div>, document.body)}
    </>}
  </div>;
}

// Keep the page margins scoped to the mounted report, including after client-side navigation.
const reportPageStyle = `
  @page {
    margin: 14mm 12mm;
    @top-left { content: " "; }
    @top-center { content: " "; }
    @top-right { content: " "; }
    @bottom-left { content: "Give-AID"; font: 9pt Arial, sans-serif; color: #46564e; }
    @bottom-center { content: " "; }
    @bottom-right { content: counter(page) " / " counter(pages); font: 9pt Arial, sans-serif; color: #46564e; }
  }
`;

function ReportContent({ report, kind }: { report: Report; kind: string }) {
  const { t, locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
  const periodDate = (value: string) => date.format(new Date(value + "T00:00:00+07:00"));
  const chart = ["campaigns", "volunteers", "personnel"].includes(kind) && report.columns.length === 2
    ? report.rows.filter(row => typeof row[1] === "number") : [];
  const maximum = Math.max(1, ...chart.map(row => Number(row[1])));
  const numericColumns = report.columns.map((_, index) => report.rows.some(row => typeof row[index] === "number"));
  return <article className={styles.report} translate="no">
    <header><p>{report.organization}</p><h2>{report.title}</h2>
      <p>{t("Kỳ báo cáo")} {periodDate(report.period.from)} – {periodDate(report.period.to)}</p>
      <p>{t("Thời gian tạo")} <time dateTime={report.generatedAt}>{timestamp.format(new Date(report.generatedAt))}</time> · {t("Người tạo")} {report.creator}</p>
      <p>{t("Nguồn dữ liệu")} {report.sources.map(source =>
        `${source.name} (${t(source.status === "available" ? "Có dữ liệu" : "Tạm thời không khả dụng")})`).join(" · ")}</p>
    </header>
    {!!chart.length && <ul className={styles.bars} aria-label={t("Biểu đồ số liệu")}>
      {chart.map(([label, amount], index) => <li key={index}><span>{label}</span>
        <progress aria-label={String(label)} value={Number(amount)} max={maximum} /> <span>{number.format(Number(amount))}</span>
      </li>)}
    </ul>}
    {!report.rows.length ? <p>{t("Không có số liệu trong phạm vi đã chọn.")}</p> :
      <div className={styles.scroll}><table><thead><tr>{report.columns.map((label, index) =>
        <th key={label} scope="col" data-number={numericColumns[index] || undefined}>{label}</th>)}</tr></thead>
        <tbody>{report.rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
          <td key={column} data-number={numericColumns[column] || undefined}>{typeof cell === "number" ? number.format(cell) : cell ?? "—"}</td>)}</tr>)}</tbody>
      </table></div>}
  </article>;
}
