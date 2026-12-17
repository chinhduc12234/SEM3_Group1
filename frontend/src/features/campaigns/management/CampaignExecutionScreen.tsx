"use client";

import { toast } from "@/shared/ui/feedback";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { Legend, ProcessSteps, ProgressTrack, StatusPill } from "@/shared/ui/StatusVisuals";
import ActivityFieldWorkPanel, { type PendingActivityTask } from "./operations/ActivityFieldWorkPanel";
import ExecutionChangesPanel from "./ExecutionChangesPanel";
import base from "./CampaignReadinessScreen.module.css";
import styles from "./CampaignExecutionScreen.module.css";

type Status = "PENDING" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
type Action = "START" | "COMPLETE" | "REOPEN";
type Activity = { id: string; title: string; start: string | null; end: string | null; location: string;
  leadName: string | null; status: Status; startedAt: string | null; completedAt: string | null; note: string | null; canOperate: boolean };
type Day = { id: string; date: string | null; title: string; activities: Activity[] };
type View = { organizationId: string; title: string; timezone: string; startedAt: string | null; version: string;
  canReopen: boolean; canProposeAny: boolean; days: Day[]; status: string; canViewSummary: boolean };

const labels = { PENDING: "Chưa bắt đầu", IN_PROGRESS: "Đang diễn ra", COMPLETED: "Hoàn thành", CANCELLED: "Đã hủy" };
const tones = { PENDING: "neutral", IN_PROGRESS: "info", COMPLETED: "positive", CANCELLED: "danger" } as const;
const programStatus: Record<string, string> = { NOT_STARTED: "Chưa bắt đầu", IN_PROGRESS: "Đang diễn ra",
  SUMMARIZING: "Đang tổng kết", PENDING_REVIEW: "Chờ duyệt tổng kết", CLOSED: "Đã kết thúc" };
const statuses: Status[] = ["COMPLETED", "IN_PROGRESS", "PENDING", "CANCELLED"];
const stages = ["Sẵn sàng bắt đầu", "Vận hành", "Tổng kết", "Kết quả công khai"];

export default function CampaignExecutionScreen() {
  const { id, campaignId } = useParams<{ id: string; campaignId: string }>();
  const { locale, t } = useLocale();
  const path = `/api/campaigns/${campaignId}/execution`;
  const workspace = `/organizations/${id}/manage`;
  const [view, setView] = useState<View>();
  const [dayId, setDayId] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "ALL">("ALL");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState("");
  const linkedActivity = useRef("");
  const [editor, setEditor] = useState<{ activityId: string; action: "COMPLETE" | "REOPEN"; note: string;
    openTasks: PendingActivityTask[]; reason: string }>();
  const date = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });
  const clock = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", timeZone: view?.timezone ?? "Asia/Ho_Chi_Minh" });
  const days = view?.days ?? [];
  const rows = days.flatMap((item) => item.activities);
  const day = days.find((item) => item.id === dayId) ??
    days.find((item) => item.activities.some((row) => row.status === "IN_PROGRESS")) ??
    days.find((item) => item.activities.some((row) => row.status === "PENDING")) ??
    days.find((item) => item.activities.length > 0) ?? days[0];
  const counts = Object.fromEntries(statuses.map((status) => [status, rows.filter((row) => row.status === status).length]));
  const visibleRows = day?.activities.filter((row) => statusFilter === "ALL" || row.status === statusFilter) ?? [];
  const stage = view?.status === "CLOSED" ? 3 : ["SUMMARIZING", "PENDING_REVIEW"].includes(view?.status ?? "") ? 2 : view?.startedAt ? 1 : 0;
  const canViewSummary = !!view?.startedAt && view.canViewSummary;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<View>(path, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      if (data.organizationId !== id) throw new Error("Hồ sơ không thuộc tổ chức này.");
      setView(data);
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) { setError(failure.message); setView(undefined); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, path, revision]);

  useEffect(() => {
    if (!view || linkedActivity.current) return;
    const activityId = window.location.hash.replace(/^#activity-/, "");
    const assignedDay = view.days.find((item) => item.activities.some((row) => row.id === activityId));
    if (!assignedDay) return;
    linkedActivity.current = activityId;
    setDayId(assignedDay.id);
  }, [view]);

  useEffect(() => {
    if (linkedActivity.current && dayId) document.getElementById(`activity-${linkedActivity.current}`)?.scrollIntoView({ block: "start" });
  }, [dayId]);

  async function update(activityId: string, action: Action, note?: string, openTaskReason?: string) {
    if (!view || loading || busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`${path}/activities/${activityId}`, {
        method: "POST", body: JSON.stringify({ version: view.version, action, note, openTaskReason }),
      });
      setEditor(undefined);
      toast.success(t(action === "START" ? "Đã bắt đầu hoạt động." : action === "COMPLETE" ? "Đã lưu kết quả hoạt động." : "Đã mở lại hoạt động."));
    } catch (failure) {
      setError((failure as Error).message);
      if (action === "COMPLETE") {
        try {
          const details = await api<{ openTasks: PendingActivityTask[] }>(`${path}/activities/${activityId}`);
          setEditor((current) => current?.activityId === activityId ? { ...current, openTasks: details.openTasks } : current);
        } catch { /* Keep the original save error and form contents. */ }
      }
    }
    finally {
      setLoading(true);
      setRevision((current) => current + 1);
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editor?.note.trim()) void update(editor.activityId, editor.action, editor.note, editor.reason);
  }

  async function prepareCompletion(activityId: string) {
    if (loading || busy) return;
    setBusy(true);
    setError("");
    try {
      const details = await api<{ openTasks: PendingActivityTask[] }>(`${path}/activities/${activityId}`);
      setEditor({ activityId, action: "COMPLETE", note: "", openTasks: details.openTasks, reason: "" });
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return <div className={base.dashboard} aria-busy={loading || busy}>
    <Link href={view?.canViewSummary ? `${workspace}/campaigns/${campaignId}/readiness` : `${workspace}/field-work`}
      className={base.back}>{t(view?.canViewSummary ? "← Sẵn sàng bắt đầu" : "← Việc được giao")}</Link>
    <header className={`${base.hero} ${styles.executionHero}`}>
      <div>
        {view && <StatusPill tone={view.status === "CLOSED" ? "positive" : view.startedAt ? "info" : "neutral"}>
          {t(programStatus[view.status] ?? (view.startedAt ? "Đang diễn ra" : "Chưa bắt đầu"))}</StatusPill>}
        <h1>{t("Tiến độ hoạt động")}</h1>
        {view && <p className={styles.programName}>{view.title}</p>}
        {view && <p>{t(view.canViewSummary ? "Theo dõi lịch, kết quả và minh chứng của toàn chương trình." : "Xem lịch và công việc trong chương trình.")}</p>}
      </div>
      <div className={base.actions}>
        <button className="secondary" type="button" disabled={loading || busy} onClick={() => {
          setError(""); setLoading(true); setRevision((current) => current + 1);
        }}>{t("Tải lại")}</button>
        {canViewSummary && <Link className={stage > 1 || counts.PENDING + counts.IN_PROGRESS === 0 ? "primary" : "secondary"}
          href={`${workspace}/campaigns/${campaignId}/execution/summary`}>{t("Tổng kết chương trình")}</Link>}
      </div>
    </header>
    {error && <p className="notice error" role="alert">{t(error)}</p>}
    {loading && <p role="status">{t("Đang tải tiến độ hoạt động…")}</p>}
    {view && <>
      {view.canViewSummary && <ProcessSteps labels={stages.map((label) => t(label))} current={stage} finished={stage === 3} />}
      <section className={`${base.panel} ${styles.progressPanel}`} aria-labelledby="execution-progress">
        <div className={styles.progressHeader}>
          <div><h2 id="execution-progress">{t("Tiến độ thực hiện")}</h2>
            {view.startedAt && <p>{t("Bắt đầu lúc")} <time dateTime={view.startedAt}>{clock.format(new Date(view.startedAt))}</time></p>}</div>
          <p className={styles.progressTotal}><strong>{counts.COMPLETED}/{rows.length}</strong> {t("hoạt động hoàn thành")}</p>
        </div>
        <ProgressTrack limit={rows.length} segments={statuses.map((status) => ({ value: counts[status], tone: tones[status] }))}
          label={statuses.map((status) => `${t(labels[status])} ${counts[status]}`).join(", ")} />
        <Legend items={statuses.map((status) => ({ label: `${t(labels[status])} · ${counts[status]}`, tone: tones[status] }))} />
      </section>
      <section className={base.panel} aria-labelledby="execution-days">
        <h2 id="execution-days">{t("Lịch hoạt động")}</h2>
        {!view.startedAt && <p>{t("Có thể cập nhật tiến độ sau khi chương trình bắt đầu.")}</p>}
        {day && <div className={styles.scheduleFilters}>
          <label className={styles.dayPicker}>{t("Ngày hoạt động")}
            <select value={day.id} onChange={(event) => { linkedActivity.current = ""; setDayId(event.target.value); }}>
              {days.map((item) => <option key={item.id} value={item.id}>{item.date
                ? date.format(new Date(item.date + "T00:00:00Z")) + " · " : ""}{item.title} ({item.activities.length})</option>)}
            </select>
          </label>
          <label className={styles.dayPicker}>{t("Trạng thái hoạt động")}
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as Status | "ALL")}>
              <option value="ALL">{t("Tất cả trạng thái")}</option>
              {statuses.map((status) => <option key={status} value={status}>{t(labels[status])}</option>)}
            </select>
          </label>
        </div>}
        {!day?.activities.length && <p>{t("Chưa có hoạt động cho ngày này.")}</p>}
        {!!day?.activities.length && !visibleRows.length && <p>{t("Không có hoạt động khớp với bộ lọc.")}</p>}
        <ol className={styles.list}>{visibleRows.map((activity) => <li key={activity.id} id={`activity-${activity.id}`}
          className={styles.activity} data-status={activity.status}>
          <header>
            <div><h3>{activity.title}</h3>
              <p className={styles.slot}>{[activity.start?.slice(0, 5), activity.end?.slice(0, 5)].filter(Boolean).join(" – ")}</p>
              {activity.location && <p>{t("Địa điểm")} · {activity.location}</p>}
              {activity.leadName && <p>{t("Phụ trách")} · {activity.leadName}</p>}
            </div>
            <StatusPill tone={tones[activity.status]}>{t(labels[activity.status])}</StatusPill>
          </header>
          {activity.startedAt && <p>{t("Bắt đầu lúc")} {clock.format(new Date(activity.startedAt))}</p>}
          {activity.completedAt && <p>{t("Hoàn thành lúc")} {clock.format(new Date(activity.completedAt))}</p>}
          {activity.note && <div className={styles.savedResult}><strong>{t(activity.status === "CANCELLED" ? "Lý do hủy" : "Kết quả hoạt động")}</strong>
            <p className={styles.result}>{activity.note}</p></div>}
          {view.startedAt && <div className={base.actions}>
            <button type="button" className="secondary" aria-expanded={expanded === activity.id}
              onClick={() => setExpanded(expanded === activity.id ? "" : activity.id)}>{t("Công việc và minh chứng")}</button>
            {activity.canOperate && activity.status === "PENDING" && <button type="button" className="primary" disabled={busy || loading}
              onClick={() => void update(activity.id, "START")}>{t("Bắt đầu hoạt động")}</button>}
            {activity.canOperate && activity.status === "IN_PROGRESS" && <button type="button" className="primary" disabled={busy || loading}
              onClick={() => void prepareCompletion(activity.id)}>{t("Hoàn thành hoạt động")}</button>}
            {view.canReopen && activity.status === "COMPLETED" && <button type="button" className="secondary" disabled={busy || loading}
              onClick={() => setEditor({ activityId: activity.id, action: "REOPEN", note: "", openTasks: [], reason: "" })}>{t("Mở lại hoạt động")}</button>}
          </div>}
          {expanded === activity.id && <ActivityFieldWorkPanel campaignId={campaignId} activityId={activity.id} workspace={workspace}
            onChange={() => { setLoading(true); setRevision((current) => current + 1); }} />}
          {editor?.activityId === activity.id && <form className={`${styles.editor} ${styles.actionForm}`} onSubmit={save}>
            <label>{t(editor.action === "COMPLETE" ? "Kết quả hoạt động" : "Lý do mở lại")}
              <small>{t(editor.action === "COMPLETE" ? "Ghi việc đã làm và kết quả thực tế để quản lý đối chiếu." : "Nêu nội dung người phụ trách cần kiểm tra hoặc bổ sung.")}</small>
              <textarea required autoFocus maxLength={2000} value={editor.note} disabled={busy}
                onChange={(event) => setEditor({ ...editor, note: event.target.value })} />
            </label>
            {editor.openTasks.length > 0 && <div className={styles.formWarning}>
              <p>{t("Vẫn còn nhiệm vụ mở")}</p>
              <ul>{editor.openTasks.map((task) => <li key={task.id}>{task.name}</li>)}</ul>
              <label>{t("Lý do chốt khi còn nhiệm vụ")}
                <textarea maxLength={500} required disabled={busy} value={editor.reason}
                  onChange={(event) => setEditor({ ...editor, reason: event.target.value })} />
              </label>
            </div>}
            <div className={base.actions}>
              <button className="primary" type="submit" disabled={busy || loading || !editor.note.trim() ||
                (editor.openTasks.length > 0 && !editor.reason.trim())}>{t(editor.action === "COMPLETE" ? "Lưu và hoàn thành" : "Xác nhận mở lại")}</button>
              <button className="secondary" type="button" disabled={busy} onClick={() => setEditor(undefined)}>{t("Hủy")}</button>
            </div>
          </form>}
        </li>)}</ol>
      </section>
      {view.startedAt && <ExecutionChangesPanel path={path + "/changes"} campaignVersion={view.version}
        options={rows.filter(row => (row.canOperate || view.canProposeAny) &&
          (row.status === "PENDING" || row.status === "IN_PROGRESS"))}
        onChange={() => { setLoading(true); setRevision((current) => current + 1); }} />}
    </>}
  </div>;
}
