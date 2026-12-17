"use client";

import { toast } from "@/shared/ui/feedback";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { Legend, ProgressTrack, StatusPill } from "@/shared/ui/StatusVisuals";
import TeamEvidence from "./TeamEvidence";
import TeamExpensePanel from "./TeamExpensePanel";
import ExecutionChangesPanel from "./ExecutionChangesPanel";
import { WorkspaceIcon, type WorkspaceIconName } from "@/features/organizations/workspace/components/WorkspaceUI";
import { suggestedTeamStep, workCounts } from "./teamTimeline";
import styles from "./CampaignTeamExecutionScreen.module.css";

type State = "PENDING" | "IN_PROGRESS" | "EXCEPTION_PENDING" | "COMPLETED" | "CANCELLED";
type Evidence = { id: string; note: string; sentAt: string; sender: string };
type Work = { id: string; title: string; description: string; start: string | null; end: string | null;
  location: string; status: State; startedAt: string | null; completedAt: string | null; note: string | null;
  exceptionReason: string | null; evidence: Evidence[]; canOperate?: boolean; exceptionKind?: string | null };
type Day = { id: string; date: string | null; title: string; location: string; description: string; activities: Work[] };
type AttendanceStatus = "PRESENT" | "ABSENT";
type Attendance = { date: string | null; recordedAt: string | null; canRecord: boolean;
  entries: { registrationId: string; fullName: string; status: AttendanceStatus | null }[] };
type Team = { id: string; name: string; description: string; canOperate: boolean; canReviewException: boolean;
  attendance: Attendance; days: Day[] };
type View = { organizationId: string; title: string; timezone: string; version: string; startedAt: string | null;
  status: string; teams: Team[]; canViewSummary?: boolean; teamExecutionEnabled?: boolean };
type Send = (path: string, method: "POST" | "PUT", body: object, confirmation: string, evidenceUploaded?: boolean) => Promise<boolean>;

const states: Record<State, { label: string; tone: "neutral" | "info" | "warning" | "positive" | "danger" }> = {
  PENDING: { label: "Chưa bắt đầu", tone: "neutral" },
  IN_PROGRESS: { label: "Đang diễn ra", tone: "info" },
  EXCEPTION_PENDING: { label: "Chờ xử lý thay đổi", tone: "warning" },
  COMPLETED: { label: "Hoàn thành", tone: "positive" },
  CANCELLED: { label: "Đã hủy", tone: "danger" },
};

function CompletionTrack({ activities, title }: { activities: Work[]; title: string }) {
  const { t } = useLocale();
  const { done, cancelled, open } = workCounts(activities);
  return <div className={styles.progress}>
    <div className={styles.line}><strong>{title}</strong><span><b>{done + cancelled}/{activities.length}</b> {t("phần việc đã chốt")}</span></div>
    <ProgressTrack limit={activities.length} value={done + cancelled} label={`${t("Hoàn thành")} ${done} · ${t("Đã hủy")} ${cancelled} · ${t("Còn mở")} ${open}`}
      segments={[{ value: done, tone: "positive" }, { value: cancelled, tone: "danger" }]} />
    <Legend items={[{ label: `${t("Hoàn thành")} · ${done}`, tone: "positive" },
      { label: `${t("Đã hủy")} · ${cancelled}`, tone: "danger" }, { label: `${t("Còn mở")} · ${open}`, tone: "neutral" }]} />
  </div>;
}

function TeamProgressRing({ closed, total }: { closed: number; total: number }) {
  const { t } = useLocale();
  const percent = total ? Math.round(100 * closed / total) : 0;
  return <section className={styles.ringCard} aria-label={t("Tiến độ của đội")}>
    <div className={styles.ring} role="progressbar" aria-label={t("Tiến độ của đội")}
      aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="42" />
        <circle cx="50" cy="50" r="42" pathLength="100" strokeDasharray={`${percent} 100`} />
      </svg>
      <span><strong>{percent}%</strong><small>{t("Tiến độ")}</small></span>
    </div>
    <p><strong>{closed}/{total}</strong> {t("phần việc đã chốt")}</p>
  </section>;
}

function FirstAttendance({ team, send, busy, dateLabel, onEdit }: {
  team: Team; send: Send; busy: boolean; dateLabel: string; onEdit: () => void;
}) {
  const { t } = useLocale();
  const { attendance } = team;
  const [editing, setEditing] = useState(false);
  const [picks, setPicks] = useState<Record<string, AttendanceStatus>>({});
  const present = attendance.entries.filter((entry) => entry.status === "PRESENT").length;
  const marked = attendance.entries.filter((entry) => !!entry.status).length;
  const changeable = attendance.canRecord && attendance.entries.length > 0;
  if (!attendance.date) return null;
  return <section id="team-attendance" className={styles.attendance} aria-label={t("Điểm danh ngày đầu")}>
    <div className={styles.line}>
      <div><h3>{t("Điểm danh ngày đầu")}</h3><p>{dateLabel}</p></div>
      {changeable && <button type="button" className={marked === attendance.entries.length ? "secondary" : "primary"}
        aria-expanded={editing} onClick={() => {
          if (!editing) onEdit();
          setEditing(!editing);
          setPicks({});
        }}>{t(editing ? "Đóng biểu mẫu" : "Ghi điểm danh")}</button>}
    </div>
    {attendance.entries.length > 0 ? <div className={styles.progress}>
      <p><strong>{present}/{attendance.entries.length}</strong> {t("tình nguyện viên có mặt")} · {marked}/{attendance.entries.length} {t("đã ghi điểm danh")}</p>
      <ProgressTrack limit={attendance.entries.length} value={marked} segments={[{ value: present, tone: "positive" }, { value: marked - present, tone: "warning" }]}
        label={`${t("Có mặt")} ${present} · ${t("Vắng mặt")} ${marked - present} · ${t("Chưa điểm danh")} ${attendance.entries.length - marked}`} />
    </div> : <p>{t("Đội không có tình nguyện viên cần điểm danh trong ngày đầu.")}</p>}
    {editing && changeable && <form className={styles.form} onSubmit={async (event) => {
      event.preventDefault();
      const entries = attendance.entries.map((entry) => ({ registrationId: entry.registrationId, status: picks[entry.registrationId] ?? entry.status }));
      if (entries.some((entry) => !entry.status)) return;
      if (await send(`teams/${team.id}/attendance`, "PUT", { entries }, "Đã lưu điểm danh ngày đầu.")) setEditing(false);
    }}>
      <p>{t("Chọn có mặt hoặc vắng mặt cho từng người đã xác nhận tham gia.")}</p>
      {attendance.entries.map((entry) => <label className={styles.attendanceRow} key={entry.registrationId}>{entry.fullName}
        <select required value={picks[entry.registrationId] ?? entry.status ?? ""}
          onChange={(event) => setPicks({ ...picks, [entry.registrationId]: event.target.value as AttendanceStatus })}>
          <option value="">{t("Chưa điểm danh")}</option><option value="PRESENT">{t("Có mặt")}</option><option value="ABSENT">{t("Vắng mặt")}</option>
        </select></label>)}
      <button className="primary" disabled={busy} type="submit">{t("Lưu điểm danh")}</button>
    </form>}
    {!editing && marked > 0 && <details><summary>{t("Xem danh sách điểm danh")}</summary>
      <ul className={styles.entries}>{attendance.entries.map((entry) => <li key={entry.registrationId} className={styles.line}>
        <span>{entry.fullName}</span><StatusPill tone={entry.status === "PRESENT" ? "positive" : entry.status === "ABSENT" ? "warning" : "neutral"}>
          {t(entry.status === "PRESENT" ? "Có mặt" : entry.status === "ABSENT" ? "Vắng mặt" : "Chưa điểm danh")}
        </StatusPill>
      </li>)}</ul>
    </details>}
  </section>;
}

function TeamActivity({ work, team, campaignId, busy, started, send, reload, expanded, onToggle }: {
  work: Work; team: Team; campaignId: string; busy: boolean; started: boolean; send: Send; reload: () => void;
  expanded: boolean; onToggle: () => void;
}) {
  const { t } = useLocale();
  const [panel, setPanel] = useState<"COMPLETE" | "EXCEPTION" | "REJECT_EXCEPTION" | "RESCHEDULE">();
  const [expenses, setExpenses] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ file: File; id: string }>(undefined);
  const base = `teams/${team.id}/activities/${work.id}`;
  const route = `/api/campaigns/${campaignId}/team-execution/${base}`;
  const canEdit = started && team.canOperate && work.canOperate !== false && work.status !== "COMPLETED" && work.status !== "CANCELLED" &&
    work.status !== "EXCEPTION_PENDING";
  const time = [work.start?.slice(0, 5), work.end?.slice(0, 5)].filter(Boolean).join(" – ");
  const status = states[work.status];

  async function upload(form: HTMLFormElement) {
    const inputs = new FormData(form);
    const files = [inputs.get("cameraFile"), inputs.get("file")];
    const file = files.find((item): item is File => item instanceof File && item.size > 0);
    if (!file) throw new Error("Hãy gửi ảnh minh chứng mới của phần việc này.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Chọn tệp minh chứng tối đa 5 MB.");
    if (attempt.current?.file !== file) attempt.current = { file, id: crypto.randomUUID() };
    const data = new FormData();
    data.set("file", file);
    data.set("reportId", attempt.current.id);
    return (await api<Evidence>(route + "/evidence", { method: "POST", body: data })).id;
  }

  async function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!panel || uploading || busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const note = String(fields.get("note") ?? "").trim();
    const openTaskReason = String(fields.get("openTaskReason") ?? "").trim();
    if (!note) return;
    setError(""); setUploading(true);
    try {
      const evidenceId = panel !== "REJECT_EXCEPTION" ? await upload(form) : undefined;
      const saved = panel === "RESCHEDULE"
        ? await send("../execution/changes", "POST", { activityId: work.id, teamId: team.id, evidenceId, kind: "RESCHEDULE", reason: note,
          start: String(fields.get("start")) + ":00", end: String(fields.get("end")) + ":00", location: fields.get("location") }, "Đã gửi đề xuất thay đổi.", !!evidenceId)
        : await send(base, "POST", { action: panel, note, evidenceId, openTaskReason },
          panel === "COMPLETE" ? "Đã lưu kết quả của đội." : "Đã lưu báo cáo thay đổi.", !!evidenceId);
      if (saved) { setPanel(undefined); attempt.current = undefined; }
    } catch (failure) { setError((failure as Error).message); }
    finally { setUploading(false); }
  }

  const activityId = `team-work-${team.id}-${work.id}`;
  return <article className={styles.activity} data-state={work.status}>
    <span className={styles.activityMarker} aria-hidden="true">
      {work.status === "COMPLETED" ? <WorkspaceIcon name="check" /> : work.status === "CANCELLED" ? <WorkspaceIcon name="close" /> : <WorkspaceIcon name="clock" />}
    </span>
    <h4 className={styles.activityHeading}>
      <button id={activityId} type="button" className={`${styles.activityToggle} quiet`} aria-expanded={expanded}
        aria-controls={activityId + "-details"} onClick={onToggle}>
        <span className={styles.time}><WorkspaceIcon name="clock" />{time || t("Chưa chốt giờ")}</span>
        <span className={styles.activityLabel}><strong>{work.title}</strong>{work.location && <small>{work.location}</small>}</span>
        <span className={styles.activityStatus}><StatusPill tone={status.tone}>{t(status.label)}</StatusPill>
          <span className={styles.chevron} aria-hidden="true">⌄</span></span>
      </button>
    </h4>
    <div id={activityId + "-details"} className={styles.activityBody} hidden={!expanded}>
    {work.description && <p>{work.description}</p>}
    {work.note && <div className={styles.saved}><strong>{t("Kết quả hoạt động")}</strong><p>{work.note}</p></div>}
    {work.exceptionReason && <div className={styles.saved}><strong>{t("Lý do thay đổi")}</strong><p>{work.exceptionReason}</p></div>}
    {!!work.evidence.length && <details className={styles.proofs}>
      <summary>{t("Minh chứng đã gửi")} · {work.evidence.length}</summary>
      <ul className={styles.entries}>{work.evidence.map((item) => <li key={item.id}>
        {item.note && <p>{item.note}</p>}
        <TeamEvidence path={route + "/evidence/" + item.id} />
      </li>)}</ul>
    </details>}
    {started && <div className={styles.activityControls}>
      {(canEdit || team.canReviewException && work.status === "EXCEPTION_PENDING") && <strong>{t("Cập nhật trạng thái")}</strong>}
      <div className={styles.actions}>
      {canEdit && work.status === "PENDING" && <button type="button" className="primary" disabled={busy || uploading}
        onClick={() => void send(base, "POST", { action: "START" }, "Đã bắt đầu hoạt động.")}>{t("Bắt đầu phần việc")}</button>}
      {canEdit && work.status === "IN_PROGRESS" && <button type="button" className="primary" disabled={busy || uploading}
        aria-expanded={panel === "COMPLETE"}
        onClick={() => setPanel(panel === "COMPLETE" ? undefined : "COMPLETE")}>{t("Hoàn thành và gửi ảnh")}</button>}
      {team.canReviewException && work.status === "EXCEPTION_PENDING" && <>
        <button type="button" className="primary" disabled={busy} onClick={() => void send(base, "POST", { action: "APPROVE_EXCEPTION" },
          "Đã lưu báo cáo thay đổi.")}>{t("Duyệt hủy phần việc")}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => setPanel(panel === "REJECT_EXCEPTION" ? undefined : "REJECT_EXCEPTION")}>{t("Từ chối")}</button>
      </>}
        {canEdit && <button type="button" className="secondary" disabled={busy || uploading} aria-expanded={panel === "RESCHEDULE"}
          onClick={() => setPanel(panel === "RESCHEDULE" ? undefined : "RESCHEDULE")}>{t("Đề xuất đổi lịch")}</button>}
        {canEdit && <button type="button" className="secondary" data-variant="danger" disabled={busy || uploading} aria-expanded={panel === "EXCEPTION"}
          onClick={() => setPanel(panel === "EXCEPTION" ? undefined : "EXCEPTION")}>{t("Đề xuất hủy phần việc")}</button>}
      </div>
      <button type="button" className="quiet" aria-expanded={expenses} onClick={() => setExpenses(!expenses)}>{t("Chi phí phát sinh")}</button>
    </div>}
    {error && <p className="notice error" role="alert">{t(error)}</p>}
    {panel && (canEdit || panel === "REJECT_EXCEPTION") && <form className={styles.form} onSubmit={commit}>
      <h5>{t(panel === "COMPLETE" ? "Ghi kết quả và gửi ảnh" : panel === "REJECT_EXCEPTION" ? "Lý do từ chối" : "Gửi thay đổi cho Quản lý chiến dịch")}</h5>
      <label>{t(panel === "COMPLETE" ? "Kết quả hoạt động" : "Lý do thay đổi")}<textarea name="note" required rows={3}
        minLength={panel === "RESCHEDULE" ? 5 : 1} maxLength={panel === "RESCHEDULE" ? 1000 : 2000} /></label>
      {panel === "RESCHEDULE" && <div className={styles.columns}>
        <label>{t("Giờ bắt đầu")}<input type="time" name="start" required defaultValue={work.start?.slice(0, 5)} /></label>
        <label>{t("Giờ kết thúc")}<input type="time" name="end" required defaultValue={work.end?.slice(0, 5)} /></label>
        <label>{t("Địa điểm")}<input name="location" required maxLength={400} defaultValue={work.location} /></label>
      </div>}
      {panel !== "REJECT_EXCEPTION" && <div className={styles.columns}>
        <label>{t("Ảnh minh chứng")}<small>{t("Bắt buộc. Chọn ảnh JPG hoặc PNG tối đa 5 MB.")}</small>
          <input name="file" type="file" accept="image/jpeg,image/png" /></label>
        <label>{t("Chụp ảnh bằng điện thoại")}<input name="cameraFile" type="file" accept="image/*" capture="environment" /></label>
      </div>}
      {panel === "COMPLETE" && <details><summary>{t("Còn nhiệm vụ chưa hoàn thành?")}</summary>
        <label>{t("Lý do chốt khi còn nhiệm vụ")}<textarea name="openTaskReason" rows={2} maxLength={500} /></label>
      </details>}
      <div className={styles.actions}><button type="submit" className="primary" disabled={uploading || busy}>
        {t(uploading ? "Đang gửi…" : panel === "COMPLETE" ? "Lưu và hoàn thành" : "Gửi báo cáo")}</button>
        <button type="button" className="secondary" disabled={uploading || busy} onClick={() => setPanel(undefined)}>{t("Hủy")}</button></div>
    </form>}
    {expenses && <TeamExpensePanel campaignId={campaignId} teamId={team.id} activityId={work.id} onChange={reload} />}
    </div>
  </article>;
}

export default function CampaignTeamExecutionScreen() {
  const { id, campaignId } = useParams<{ id: string; campaignId: string }>();
  const { t, locale } = useLocale();
  const route = `/api/campaigns/${campaignId}/team-execution`;
  const base = `/organizations/${id}/manage/campaigns/${campaignId}`;
  const [view, setView] = useState<View>();
  const [teamId, setTeamId] = useState("");
  const [selectedStep, setSelectedStep] = useState<{ teamId: string; key: string }>();
  const [openActivity, setOpenActivity] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const reload = () => { setLoading(true); setRevision((value) => value + 1); };
  const team = view?.teams.find((item) => item.id === teamId) ?? view?.teams[0];
  const legacyExecution = !!view?.startedAt && view.teamExecutionEnabled === false;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
  const dateLabel = (value: string | null) => value ? date.format(new Date(value + "T00:00:00Z")) : "";
  const all = view?.teams.flatMap((item) => item.days.flatMap((day) => day.activities)) ?? [];
  const allClosed = all.length > 0 && workCounts(all).open === 0;
  const teamWork = team?.days.flatMap((day) => day.activities) ?? [];
  const teamCounts = workCounts(teamWork);
  const steps = team ? [
    ...(team.attendance.date ? ["attendance"] : []),
    ...team.days.map((day) => day.id),
    "result",
  ] : [];
  const needsAttendance = !!team?.attendance.canRecord && team.attendance.entries.some((entry) => !entry.status);
  const step = selectedStep?.teamId === team?.id && steps.includes(selectedStep?.key ?? "")
    ? selectedStep?.key : team && suggestedTeamStep(team.days, needsAttendance);
  const stepIndex = step ? steps.indexOf(step) : -1;
  const dayIndex = team?.days.findIndex((day) => day.id === step) ?? -1;
  const currentDay = team?.days[dayIndex];
  const closed = teamCounts.done + teamCounts.cancelled;
  const marked = team?.attendance.entries.filter((entry) => !!entry.status).length ?? 0;
  const rosterSize = team?.attendance.entries.length ?? 0;
  const defaultActivity = currentDay?.activities.find((item) => item.status === "IN_PROGRESS")
    ?? currentDay?.activities.find((item) => item.status === "PENDING");
  const activeActivity = openActivity ?? (team && defaultActivity ? `team-work-${team.id}-${defaultActivity.id}` : "");
  const awaitingReview = view?.teams.flatMap((item) => item.canReviewException ? item.days.flatMap((day) =>
    day.activities.filter((work) => work.status === "EXCEPTION_PENDING").map((work) => ({ team: item, day, activity: work }))) : []) ?? [];
  const [targetWork, setTargetWork] = useState("");

  useEffect(() => {
    if (!targetWork || !team) return;
    const target = document.getElementById(targetWork);
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
    setTargetWork("");
  }, [step, team, targetWork]);

  useEffect(() => {
    const controller = new AbortController();
    api<View>(route, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      if (data.organizationId !== id) throw new Error("Hồ sơ không thuộc tổ chức này.");
      setView(data);
      setConflict(false);
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, route, revision]);

  const send: Send = async (path, method, body, confirmation, evidenceUploaded) => {
    if (!view || busy || conflict) return false;
    setBusy(true);
    setError("");
    try {
      // Uploading evidence creates a new campaign revision. Read that revision before the related transition.
      const version = evidenceUploaded ? (await api<View>(route)).version : view.version;
      const target = path.startsWith("../") ? `/api/campaigns/${campaignId}/` + path.slice(3) : route + "/" + path;
      await api(target, { method, body: JSON.stringify({ ...body, version }) });
      toast.success(t(confirmation));
      reload();
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      if (failure instanceof ApiError && failure.status === 409) setConflict(true);
      else if (evidenceUploaded) reload();
      return false;
    } finally { setBusy(false); }
  };

  function selectStep(key: string) {
    if (!team || !steps.includes(key)) return;
    setSelectedStep({ teamId: team.id, key });
    if (step !== key) setOpenActivity(undefined);
  }

  function stepButton(key: string, icon: WorkspaceIconName, title: string, caption: string, state: "waiting" | "active" | "complete") {
    return <li key={key}><button type="button" className={`${styles.step} quiet`} data-state={state}
      aria-current={step === key ? "step" : undefined} onClick={() => selectStep(key)}>
      <span className={styles.stepIcon}><WorkspaceIcon name={state === "complete" ? "check" : icon} /></span>
      <span className={styles.stepText}><strong>{title}</strong><small>{caption}</small></span>
    </button></li>;
  }

  return <div className={styles.timelineShell}>
    <header className={styles.timelineHeader}>
      <Link className={styles.backLink} href={view?.canViewSummary ? base + "/readiness" : `/organizations/${id}/manage/field-work`}>
        ← {t(view?.canViewSummary ? "Điều hành chương trình" : "Công việc của tôi")}
      </Link>
      <div className={styles.headerInfo}>
        <p>{t("Lịch và cập nhật của đội")}</p><h1>{view?.title ?? t("Lịch công việc theo ngày")}</h1>
        {team && <div className={styles.headerMeta}><strong>{team.name}</strong>
          <span><WorkspaceIcon name="calendar" />{team.days.length} {t("ngày hoạt động")}</span>
          <span><WorkspaceIcon name="work" />{teamWork.length} {t("hoạt động")}</span>
        </div>}
      </div>
      {view && <div className={styles.headerActions}>
        <StatusPill tone={allClosed ? "positive" : view.startedAt ? "info" : "neutral"}>
          {t(allClosed ? view.canViewSummary || view.teams.length > 1 ? "Đã chốt toàn bộ công việc hiện trường" : "Đã chốt phần việc của đội"
            : view.startedAt ? "Đang diễn ra" : "Chưa bắt đầu")}
        </StatusPill>
        {view.canViewSummary && view.startedAt && <Link className={styles.backLink} href={base + "/execution/summary"}>{t("Tổng kết chương trình")}</Link>}
        {view.canViewSummary && view.startedAt && !legacyExecution && <a className={styles.backLink} href="#execution-changes">{t("Xem đề nghị thay đổi")}</a>}
        {view.canViewSummary && <Link className={styles.backLink} href={base + "?tab=information"}>{t("Thông tin chương trình")}</Link>}
      </div>}
    </header>
    {error && <p className="notice error" role="alert">{t(error)} <button type="button" className="secondary" disabled={loading || busy} onClick={() => { setError(""); reload(); }}>{t("Tải lại")}</button></p>}
    {loading && !view && <p role="status">{t("Đang tải công việc của đội…")}</p>}
    {view && !view.startedAt && <p className="notice">{t("Có thể cập nhật tiến độ sau khi chương trình bắt đầu.")}</p>}
    {legacyExecution && <p><Link href={base + "/execution"}>{t("Xem tiến độ hoạt động trước đây")}</Link></p>}
    {view && !team && <p>{t("Chưa có phần việc được giao cho đội.")}</p>}
    {view && team && !legacyExecution && <div className={styles.timelineLayout}>
      <aside className={styles.timelineSidebar}>
        <TeamProgressRing closed={closed} total={teamWork.length} />
        {view.teams.length > 1 && <label className={styles.teamPicker}>{t("Chọn đội để xem")}
          <select value={team.id} onChange={(event) => { setTeamId(event.target.value); setOpenActivity(undefined); }}>
            {view.teams.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>}
        <nav id="team-schedule" className={styles.stepNav} aria-label={t("Lịch công việc theo ngày")}>
          <h2>{t("Lịch công việc theo ngày")}</h2>
          <ol>
            {team.attendance.date && stepButton("attendance", "people", t("Điểm danh ngày đầu"),
              `${marked}/${rosterSize} ${t("đã ghi điểm danh")}`, rosterSize > 0 && marked === rosterSize ? "complete" : "waiting")}
            {team.days.map((day, index) => {
              const count = workCounts(day.activities);
              return stepButton(day.id, "calendar", `${t("Ngày hoạt động")} ${index + 1}`,
                `${count.done + count.cancelled}/${day.activities.length} ${t("hoạt động")}`,
                day.activities.length > 0 && count.open === 0 ? "complete"
                  : day.activities.some((item) => item.status !== "PENDING") ? "active" : "waiting");
            })}
            {stepButton("result", "flag", t("Kết quả của đội"), `${teamCounts.open} ${t("Còn mở").toLowerCase()}`,
              closed > 0 && teamCounts.open === 0 ? "complete" : "waiting")}
          </ol>
        </nav>
        {steps.length > 1 && <div className={styles.stepPager}>
          <button type="button" className="secondary" disabled={stepIndex <= 0} onClick={() => selectStep(steps[stepIndex - 1])}>{t("← Bước trước")}</button>
          <button type="button" className="secondary" disabled={stepIndex >= steps.length - 1} onClick={() => selectStep(steps[stepIndex + 1])}>{t("Bước tiếp →")}</button>
        </div>}
      </aside>
      <div className={styles.timelineMain} key={team.id}>
        {view.teams.length > 1 && <section className={styles.timelinePanel}>
          <div className={styles.panelBody}><CompletionTrack activities={all} title={t("Tiến độ toàn chương trình theo đội")} /></div>
        </section>}
        {awaitingReview.length > 0 && <section className={styles.timelinePanel} aria-label={t("Báo cáo đội đang chờ duyệt")}>
          <div className={styles.panelBody}>
            <div className={styles.line}><h2>{t("Báo cáo đội đang chờ duyệt")}</h2><StatusPill tone="warning">{awaitingReview.length}</StatusPill></div>
            <ul className={styles.entries}>{awaitingReview.map(({ team: assigned, day, activity }) => <li className={styles.line} key={assigned.id + activity.id}>
              <span>{assigned.name} · {activity.title}</span>
              <button type="button" className="secondary" onClick={() => {
                setTeamId(assigned.id); setSelectedStep({ teamId: assigned.id, key: day.id });
                const target = `team-work-${assigned.id}-${activity.id}`;
                setOpenActivity(target); setTargetWork(target);
              }}>{t("Xem báo cáo của đội")}</button>
            </li>)}</ul>
          </div>
        </section>}
        <section className={styles.timelinePanel} aria-label={team.name}>
          <header className={styles.panelHeader}>
            <div className={styles.line}>
              <p>{currentDay ? `${t("Ngày hoạt động")} ${dayIndex + 1}${currentDay.date ? " · " + dateLabel(currentDay.date) : ""}` : team.name}</p>
              {!team.canOperate && <StatusPill>{t("Chỉ xem")}</StatusPill>}
            </div>
            <h2>{currentDay?.title || t(step === "attendance" ? "Điểm danh ngày đầu" : "Kết quả của đội")}</h2>
            {currentDay?.location && <div className={styles.headerMeta}><WorkspaceIcon name="pin" />{currentDay.location}</div>}
          </header>
          <div className={styles.panelBody}>
            {step === "attendance" && <FirstAttendance team={team} send={send} busy={busy || loading || conflict} dateLabel={dateLabel(team.attendance.date)} onEdit={() => selectStep("attendance")} />}
            {currentDay && <>
              <div className={styles.dayProgress}><CompletionTrack activities={currentDay.activities} title={t("Tiến độ trong ngày")} /></div>
              {currentDay.description && <p>{currentDay.description}</p>}
              {!currentDay.activities.length && <p className={styles.empty}>{t("Đội chưa có hoạt động trong ngày này.")}</p>}
              <div className={styles.activityList} key={currentDay.id}>{currentDay.activities.map((work) => {
                const key = `team-work-${team.id}-${work.id}`;
                return <TeamActivity key={work.id} work={work} team={team} campaignId={campaignId}
                  expanded={activeActivity === key} onToggle={() => setOpenActivity(activeActivity === key ? "" : key)}
                  busy={busy || loading || conflict} started={!!view.startedAt} send={send} reload={reload} />;
              })}</div>
            </>}
            {step === "result" && <>
              <div className={styles.resultBanner} data-complete={closed > 0 && teamCounts.open === 0}>
                <span><WorkspaceIcon name={closed > 0 && teamCounts.open === 0 ? "check" : "flag"} /></span>
                <strong>{t(!teamWork.length ? "Chưa có phần việc được giao cho đội." : teamCounts.open
                  ? "Chọn ngày còn phần việc chưa chốt để tiếp tục cập nhật." : "Đã chốt phần việc của đội")}</strong>
              </div>
              <CompletionTrack activities={teamWork} title={t("Tiến độ của đội")} />
              {teamCounts.open > 0 && <ul className={styles.pendingList}>
                {team.days.filter((day) => workCounts(day.activities).open > 0).map((day) =>
                  <li key={day.id}><button type="button" className="quiet" onClick={() => selectStep(day.id)}>
                    {day.title} · {workCounts(day.activities).open} {t("Còn mở").toLowerCase()}
                  </button></li>)}
              </ul>}
            </>}
          </div>
        </section>
        {view.startedAt && <ExecutionChangesPanel path={`/api/campaigns/${campaignId}/execution/changes`}
          campaignVersion={view.version} options={[]} onChange={reload} />}
        {view.startedAt && view.canViewSummary && <TeamExpensePanel campaignId={campaignId} onChange={reload} />}
      </div>
    </div>}
  </div>;
}
