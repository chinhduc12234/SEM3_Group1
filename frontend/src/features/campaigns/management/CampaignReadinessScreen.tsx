"use client";

import { useLocale } from "@/shared/i18n/LocaleProvider";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/shared/api/api";
import { Legend, ProcessSteps, ProgressTrack, StatusPill } from "@/shared/ui/StatusVisuals";
import CampaignScheduleChangePanel from "./CampaignScheduleChangePanel";
import CampaignLifecyclePanel from "./CampaignLifecyclePanel";
import CampaignIncidentsPanel from "./CampaignIncidentsPanel";
import ReadinessGoodsSummary from "./budget/ReadinessGoodsSummary";
import styles from "./CampaignReadinessScreen.module.css";
import { ConfirmManagementAction, ManagementAction, ManagementHeader } from "./components/ManagementFlow";

type Check = { code: string; level: "BLOCK" | "WARNING" | "PASS"; message: string; department: string; path: string;
  current?: number | null; target?: number | null };
type Started = { startedAt: string; submissionId: string };
type Confirmation = { section: string; current: boolean; confirmedAt: string | null };
type Readiness = { organizationId: string; title: string; version: string; readinessStamp: string;
  ready: boolean; canStart: boolean; allowedConfirmations: string[]; checks: Check[]; confirmations: Confirmation[]; started: Started | null };

const names: Record<string, string> = { CAMPAIGN: "Chiến dịch", OPERATIONS: "Vận hành", FINANCE: "Tài chính" };
const levels = { BLOCK: "Chặn", WARNING: "Cảnh báo", PASS: "Đạt" };
const tones = { BLOCK: "danger", WARNING: "warning", PASS: "positive" } as const;
const order = ["BLOCK", "WARNING", "PASS"] as const;

export default function CampaignReadinessScreen() {
  const { t, locale } = useLocale();
  const { id, campaignId } = useParams<{ id: string; campaignId: string }>();
  const path = `/api/launch/campaigns/${campaignId}`;
  const detail = `/organizations/${id}/manage/campaigns/${campaignId}`;
  const [view, setView] = useState<Readiness>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [goodsOpen, setGoodsOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<Readiness>(path, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.organizationId !== id) throw new Error("Hồ sơ không thuộc tổ chức này.");
      setView(result);
    }).catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, path, revision]);

  async function action(section?: string) {
    if (!view || loading || busy) return;
    if (!section && (!view.canStart || !view.ready || view.started)) return;
    setBusy(true);
    setLoading(true);
    setError("");
    try {
      const suffix = section ? `confirmations/${section.toLowerCase()}` : "start";
      await api(path + "/" + suffix, { method: "POST", body: JSON.stringify({ version: view.version, readinessStamp: view.readinessStamp }) });
      toast.success(t(section ? "Đã lưu xác nhận." : "Chương trình đã bắt đầu"));
    } catch (reason) { setError((reason as Error).message); }
    finally { setRevision((value) => value + 1); setBusy(false); }
  }

  const checks = view?.checks ?? [];
  const blocks = checks.filter((check) => check.level === "BLOCK").length;
  const warnings = checks.filter((check) => check.level === "WARNING").length;
  const passed = checks.length - blocks - warnings;
  const hasMetric = (check: Check) => check.current != null && check.target != null && check.target > 0;
  const visibleChecks = order.flatMap((level) => checks.filter((check) => check.level === level && (level !== "PASS" || hasMetric(check))));
  const otherPassedChecks = checks.filter((check) => check.level === "PASS" && !hasMetric(check));
  const confirmations = view?.confirmations ?? [];
  const confirmed = confirmations.filter((section) => section.current).length;
  const state = view?.started ? "Đã bắt đầu" : view?.ready ? "Sẵn sàng" : blocks ? "Chưa đủ điều kiện" : "Chờ xác nhận";
  const stateTone = view?.started || view?.ready ? "positive" : blocks ? "danger" : "warning";
  const actionHeading = blocks ? "Xử lý điều kiện bắt buộc" : view?.ready
    ? "Đã đủ điều kiện bắt đầu" : "Chờ bộ phận xác nhận";
  const actionHelp = blocks ? "Mở hồ sơ liên quan ở từng mục để xử lý điều kiện đang chặn."
    : view?.ready ? view.canStart
      ? "Bắt đầu chương trình để người phụ trách cập nhật tiến độ hoạt động."
      : "Owner hoặc Quản lý chiến dịch được phân công sẽ bắt đầu chương trình."
    : "Vận hành và Tài chính cần xác nhận số liệu hiện tại trước khi chương trình bắt đầu.";
  const checkLabels: Record<string, string> = {
    PUBLICATION: "Kế hoạch công khai", PENDING_CHANGE: "Thay đổi lịch trình", LEADS: "Người phụ trách",
    SCHEDULE: "Thời gian và địa điểm", ROSTER_UNAVAILABLE: "Đội hình tình nguyện", NO_GROUPS: "Đội hình tình nguyện",
    FUNDING: "Ngân sách tối thiểu", RECEIVER: "Điểm tiếp nhận", GOODS_UNAVAILABLE: "Tiếp nhận hiện vật",
    GOODS: "Tiếp nhận hiện vật",
  };
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
  const count = new Intl.NumberFormat(locale);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "VND" });

  function checkRows(rows: Check[]) {
    return <ul className={styles.checkList}>{rows.map((check) => {
      const title = t(checkLabels[check.code] ?? (check.code.startsWith("GROUP_") ? "Quân số tình nguyện" : names[check.department] ?? check.department));
      const metric = check.code === "FUNDING" ? money : count;
      const metricUnit = check.code === "GOODS" ? t("hạng mục đã đạt") : check.code.startsWith("GROUP_") ? t("người đã xác nhận") : "";
      const canOpenDepartment = view?.allowedConfirmations.includes(check.department);
      const readOnlyGoods = view?.canStart && check.code === "GOODS" && !canOpenDepartment;
      return <li key={check.code} data-level={check.level}>
        <div><strong>{title}</strong>
          <p>{t(check.message)}</p></div>
        <StatusPill tone={tones[check.level]}>{t(levels[check.level])}</StatusPill>
        {check.current != null && check.target != null && check.target > 0 && <div className={styles.checkMetric}>
          <span>{metric.format(check.current)} / {metric.format(check.target)} {metricUnit}</span>
          <ProgressTrack limit={check.target} segments={[{ value: check.current, tone: tones[check.level] }]}
            label={`${title} ${metric.format(check.current)} / ${metric.format(check.target)}`} />
        </div>}
        {check.code === "GOODS" && check.level === "WARNING" && <p>{t("Có thể bắt đầu nếu các điều kiện bắt buộc đều đạt và bộ phận đã xác nhận.")}</p>}
        {readOnlyGoods ? <button className="secondary" type="button" aria-expanded={goodsOpen}
          onClick={() => setGoodsOpen((open) => !open)}>{t(goodsOpen ? "Đóng đối chiếu hiện vật" : "Xem đối chiếu hiện vật")}</button>
          : (check.department === "CAMPAIGN" || canOpenDepartment) &&
            <Link href={check.path}>{t("Mở hồ sơ liên quan")} <span aria-hidden="true">↗</span></Link>}
        {readOnlyGoods && goodsOpen && <div className={styles.goodsDetail}>
          <ReadinessGoodsSummary key={campaignId} campaignId={campaignId} />
        </div>}
      </li>;
    })}</ul>;
  }

  return <div className={styles.dashboard} aria-busy={loading || busy}>
    <ManagementHeader title={view?.title ?? t("Sẵn sàng bắt đầu")} description={t(view?.started ? "Điều hành chương trình" : "Kiểm tra điều kiện và xác nhận trước khi bắt đầu.")}
      back={{ href: detail, label: t("Hồ sơ chiến dịch") }}
      context={view && <StatusPill tone={stateTone}>{t(state)}</StatusPill>}>
      <button className="secondary" type="button" disabled={busy || loading} onClick={() => {
        setError(""); setLoading(true); setRevision((value) => value + 1);
      }}>{t("Kiểm tra lại")}</button>
    </ManagementHeader>
    {error && <p className="notice error" role="alert">{t(error)}</p>}
    {loading && <p role="status">{t("Đang kiểm tra điều kiện…")}</p>}
    {view?.started ? <section className={styles.started} aria-labelledby="campaign-started-title">
      <span aria-hidden="true">✓</span>
      <div><h2 id="campaign-started-title">{t("Chương trình đã bắt đầu")}</h2><p>{t("Bắt đầu lúc")} <time dateTime={view.started.startedAt}>{time.format(new Date(view.started.startedAt))}</time></p></div>
      {(view.canStart || view.allowedConfirmations.includes("OPERATIONS")) &&
        <ManagementAction href={detail + "/team-execution"}>{t("Mở lịch và tiến độ")}</ManagementAction>}
    </section> : view && <>
      <section className={styles.nextAction} data-state={blocks ? "blocked" : view.ready ? "ready" : "waiting"}>
        <div><h2>{t(actionHeading)}</h2><p>{t(actionHelp)}</p></div>
        {view.canStart && <ConfirmManagementAction label={t("Bắt đầu chương trình")} disabled={!view.ready || busy || loading}
          description={t("Hệ thống ghi mốc bắt đầu và mở cập nhật tiến độ cho các đội.")}
          confirmLabel={t("Xác nhận bắt đầu")} onConfirm={() => void action()} />}
        <div className={styles.nextSteps}>
          <ProcessSteps labels={[t("Kiểm tra điều kiện"), t("Xác nhận bộ phận"), t("Bắt đầu chương trình")]}
            current={blocks ? 0 : view.ready ? 2 : 1} />
        </div>
      </section>
      <div className={styles.readinessSplit}>
      <section className={styles.panel} aria-labelledby="launch-checks-title">
        <div className={styles.metricHeading}><h2 id="launch-checks-title">{t("Điều kiện bắt đầu")}</h2>
          <strong>{passed}/{checks.length} {t("Điều kiện đạt")}</strong></div>
        <ProgressTrack limit={checks.length} value={passed}
          segments={[{ value: passed, tone: "positive" }, { value: warnings, tone: "warning" }, { value: blocks, tone: "danger" }]}
          label={`${t("Đạt")} ${passed}, ${t("Cảnh báo")} ${warnings}, ${t("Chặn")} ${blocks}`} />
        <Legend items={([{ label: t("Đạt") + " " + passed, tone: "positive" }, { label: t("Cảnh báo") + " " + warnings, tone: "warning" },
          { label: t("Chặn") + " " + blocks, tone: "danger" }])} />
        {visibleChecks.length > 0 && checkRows(visibleChecks)}
        {otherPassedChecks.length > 0 && <details className={styles.fold} open={!visibleChecks.length}>
          <summary>{t("Điều kiện khác đã đạt")} <strong>{otherPassedChecks.length}</strong></summary>{checkRows(otherPassedChecks)}
        </details>}
      </section>
      <section className={styles.panel} aria-labelledby="launch-confirmations">
        <div className={styles.metricHeading}><h2 id="launch-confirmations">{t("Xác nhận của bộ phận")}</h2>
          <strong>{confirmed}/{confirmations.length} {t("Đã xác nhận")}</strong></div>
        <ProgressTrack limit={confirmations.length} segments={[{ value: confirmed, tone: "positive" }]}
          label={`${t("Bộ phận đã xác nhận")} ${confirmed}/${confirmations.length}`} />
        <div className={styles.departments}>{confirmations.map((section) => {
          const name = names[section.section] ?? section.section;
          const blocked = checks.some((check) => check.department === section.section && check.level === "BLOCK");
          return <article key={section.section}>
            <div className={styles.metricHeading}><h3>{t(name)}</h3>
              <StatusPill tone={section.current ? "positive" : "warning"}>
                {t(section.current ? "Đã xác nhận" : section.confirmedAt ? "Cần xác nhận lại" : "Chờ xác nhận")}
              </StatusPill></div>
            {section.current && section.confirmedAt && <time dateTime={section.confirmedAt}>{time.format(new Date(section.confirmedAt))}</time>}
            {blocked && <p>{t("Cần xử lý điều kiện đang chặn trước khi xác nhận.")}</p>}
            {view.allowedConfirmations.includes(section.section) && !section.current && <button className="secondary" type="button"
              disabled={busy || loading || blocked} onClick={() => void action(section.section)}>
              {t(section.section === "OPERATIONS" ? "Xác nhận vận hành" : "Xác nhận tài chính")}</button>}
          </article>;
        })}</div>
      </section>
      </div>
      {view.canStart && checks.some((check) => (check.code === "PUBLICATION" && check.level === "PASS") || check.code === "LIFECYCLE") &&
        <CampaignScheduleChangePanel campaignId={campaignId} reload={() => setRevision((value) => value + 1)} />}
      <CampaignLifecyclePanel campaignId={campaignId} revision={revision} reload={() => setRevision((value) => value + 1)} />
    </>}
    {view?.started && <CampaignIncidentsPanel campaignId={campaignId} />}
  </div>;
}
