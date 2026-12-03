"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import InKindReceiptForm from "@/features/campaigns/management/budget/InKindReceiptForm";
import { ProgressTrack, StatusPill } from "@/shared/ui/StatusVisuals";
import { WorkspaceEmpty, WorkspaceIcon, WorkspaceLoading } from "../components/WorkspaceUI";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import styles from "../Workspace.module.css";
import work from "./WorkspaceFieldWorkScreen.module.css";

type Group = { id: string; name: string; target: number };
type Shift = { date: string; activityId: string; activity: string; start: string; end: string; location: string; team: string; groups: Group[]; cancelled?: boolean };
type Program = { id: string; title: string; shifts: Shift[]; canReceiveGoods: boolean; canRunActivities: boolean; canRunTeamActivities?: boolean; operationalWritesClosed?: boolean };
type ReceiptTarget = { budgetItemId: string; name: string; unit: string };
type Candidate = { registrationId: string; fullName: string };
type Task = { id: string; name: string; description: string; status: string; requiredVolunteers: number; assignedVolunteers: number;
  assignments: { id: string; registrationId: string; volunteerName: string; status: string; volunteerNote: string | null }[] };
type Selection = { program: Program; shift: Shift; group: Group };
const statusLabels: Record<string, string> = {
  OPEN: "Đang giao", ASSIGNED: "Chờ phản hồi", ACCEPTED: "Đã nhận việc", IN_PROGRESS: "Đang thực hiện", DECLINED: "Có vướng mắc", CANCELLED: "Đã hủy", COMPLETED: "Hoàn tất",
};
const taskTone = (status: string) => ["ACCEPTED", "COMPLETED"].includes(status) ? "positive" :
  status === "DECLINED" ? "danger" : status === "ASSIGNED" ? "warning" : status === "CANCELLED" ? "neutral" : "info";
const finishedTask = (task: Task) => ["COMPLETED", "CANCELLED"].includes(task.status);
const canUpdateProgress = (program: Program) => (program.canRunTeamActivities || program.canRunActivities) && !program.operationalWritesClosed;

function AssignedIntake({ campaignId, readOnly }: { campaignId: string; readOnly?: boolean }) {
  const [targets, setTargets] = useState<ReceiptTarget[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<{ inKindTargets: ReceiptTarget[] }>(`/api/donations/campaigns/${campaignId}/summary`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setTargets(result.inKindTargets); })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [campaignId]);
  if (error) return <p role="alert">{error}</p>;
  return targets ? <InKindReceiptForm campaignId={campaignId} targets={targets} onReceived={() => {}} allowReversal={false} readOnly={readOnly} />
    : <p role="status">Đang tải điểm nhận…</p>;
}

function TeamTasks({ program, shift, group, onClose }: Selection & { onClose: () => void }) {
  const { locale, t } = useLocale();
  const readOnly = !!program.operationalWritesClosed || !!shift.cancelled;
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const [tasks, setTasks] = useState<Task[]>();
  const [candidates, setCandidates] = useState<Candidate[]>();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const endpoint = `/api/volunteers/campaigns/${program.id}/activities/${shift.activityId}/groups/${group.id}`;

  useEffect(() => {
    const controller = new AbortController();
    setTasks(undefined);
    setCandidates(undefined);
    const signal = controller.signal;
    Promise.all([api<Task[]>(endpoint + "/tasks", { signal }), api<Candidate[]>(endpoint + "/task-candidates", { signal })])
      .then(([currentTasks, people]) => { if (!signal.aborted) { setTasks(currentTasks); setCandidates(people); } })
      .catch((reason: Error) => { if (!signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [endpoint, revision]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || readOnly) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api("/api/volunteers/tasks", { method: "POST", body: JSON.stringify({
        campaignId: program.id, activityId: shift.activityId, groupId: group.id,
        name: values.get("name"), description: values.get("description"),
        requiredVolunteers: Number(values.get("required")), priority: "MEDIUM",
      }) });
      form.reset();
      setSuccess("Đã tạo nhiệm vụ.");
      setRevision((value) => value + 1);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  async function assign(event: FormEvent<HTMLFormElement>, task: Task) {
    event.preventDefault();
    if (busy || readOnly) return;
    const ids = new FormData(event.currentTarget).getAll("registration");
    const remaining = task.requiredVolunteers - task.assignedVolunteers;
    setSuccess("");
    if (!ids.length || ids.length > remaining) {
      setError(ids.length ? "Số người đã chọn vượt số chỗ còn lại." : "Hãy chọn ít nhất một tình nguyện viên.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await api<Task>(`/api/volunteers/tasks/${task.id}/assignments`, {
        method: "POST", body: JSON.stringify({ registrationIds: ids }),
      });
      setTasks((rows) => rows?.map((item) => item.id === updated.id ? updated : item));
      setSuccess("Đã giao nhiệm vụ.");
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  const open = tasks?.filter((task) => !finishedTask(task)) ?? [];
  const finished = tasks?.filter(finishedTask) ?? [];

  function taskCard(task: Task) {
    const available = candidates?.filter((person) => !task.assignments.some((item) =>
      item.registrationId === person.registrationId && !["CANCELLED", "DECLINED"].includes(item.status))) ?? [];
    const received = task.assignments.filter((item) => ["ACCEPTED", "IN_PROGRESS", "COMPLETED"].includes(item.status)).length;
    const remaining = Math.max(0, task.requiredVolunteers - task.assignedVolunteers);
    return <article className={styles.workCard} key={task.id}>
      <div className={styles.workCardMeta}><h4>{task.name}</h4><StatusPill tone={taskTone(task.status)}>{statusLabels[task.status] ?? task.status}</StatusPill></div>
      <p>{task.description}</p>
      <dl className={work.taskNumbers}>
        <div><dt>Đã nhận việc</dt><dd>{received}</dd></div>
        <div><dt>Đã giao</dt><dd>{task.assignedVolunteers}/{task.requiredVolunteers}</dd></div>
        <div><dt>Còn thiếu người</dt><dd>{remaining}</dd></div>
      </dl>
      <ProgressTrack limit={task.requiredVolunteers} segments={[
        { value: received, tone: "positive" }, { value: Math.max(0, task.assignedVolunteers - received), tone: "info" },
      ]} label={t("Tiến độ giao nhiệm vụ")} />
      {task.assignments.length > 0 && <ul className={styles.taskPeople}>{task.assignments.map((item) =>
        <li key={item.id}><strong>{item.volunteerName}</strong>
          <StatusPill tone={taskTone(item.status)}>{statusLabels[item.status] ?? item.status}</StatusPill>
          {item.volunteerNote && <p>{item.volunteerNote}</p>}
        </li>)}</ul>}
      {!readOnly && remaining > 0 && !finishedTask(task) && (available.length ?
        <details className={work.disclosure}>
          <summary>Chọn người để giao việc</summary>
          <form onSubmit={(event) => void assign(event, task)}><fieldset className={styles.taskForm} disabled={busy}>
            <legend>Giao cho người đã xác nhận ca</legend>
            <p>{t("Số người có thể giao thêm")} · {remaining}</p>
            {available.map((person) => <label className={styles.taskChoice} key={person.registrationId}>
              <input type="checkbox" name="registration" value={person.registrationId} /> {person.fullName}
            </label>)}
            <button className="primary" type="submit">Xác nhận giao việc</button>
          </fieldset></form>
        </details> : <small>{t("Chưa có tình nguyện viên phù hợp để giao thêm.")}</small>)}
    </article>;
  }

  return <LocalizedTree><section id="selected-field-tasks" className={`${styles.workPanel} ${work.taskSection}`} aria-labelledby="field-tasks-title" aria-busy={busy}>
    <header className={styles.workListHeading}>
      <div>
        <h2 id="field-tasks-title" tabIndex={-1}>{t("Nhiệm vụ nhóm")} · {group.name}</h2>
        <p>{shift.activity} · <time dateTime={shift.date}>{day.format(new Date(`${shift.date}T00:00:00Z`))}</time></p>
      </div>
      <button type="button" className="secondary" onClick={onClose}>Đóng danh sách nhiệm vụ</button>
    </header>
    {readOnly && <p className={work.note}>{t("Bạn đang xem lịch sử nhiệm vụ. Các thao tác cập nhật đã đóng.")}</p>}
    {error && <p className="notice error" role="alert">{error} <button onClick={() => { setError(""); setRevision((value) => value + 1); }}>Tải lại</button></p>}
    {success && <p className="notice success" role="status">{t(success)}</p>}
    {!tasks ? !error && <WorkspaceLoading>Đang tải nhiệm vụ…</WorkspaceLoading> : <>
      {!tasks.length && <WorkspaceEmpty title="Chưa có nhiệm vụ." icon="work" compact />}
      {open.length > 0 && <section className={work.taskGroup}>
        <h3>{t("Nhiệm vụ đang mở")} <span>{open.length}</span></h3>
        <div className={styles.taskCards}>{open.map(taskCard)}</div>
      </section>}
      {!readOnly && <details className={work.disclosure} open={!tasks.length || undefined}>
        <summary>Tạo nhiệm vụ</summary>
        <form onSubmit={create}><fieldset className={`${styles.taskForm} ${work.createForm}`} disabled={busy}>
          <legend>Thông tin nhiệm vụ</legend>
          <label>Tên nhiệm vụ <input name="name" required minLength={2} maxLength={255} placeholder={t("Phát hiện vật tại bàn số 2")} /></label>
          <label>Số người cần <input name="required" required type="number" min={1} max={group.target} defaultValue={1} /></label>
          <label>Nội dung <textarea name="description" rows={3} required maxLength={4000}
            placeholder={t("Mô tả việc cần làm và kết quả cần bàn giao.")} /></label>
          <button className="primary" type="submit">Lưu nhiệm vụ</button>
        </fieldset></form>
      </details>}
      {finished.length > 0 && <details className={work.disclosure} open={!open.length || undefined}>
        <summary>{t("Lịch sử nhiệm vụ")} · {finished.length}</summary>
        <div className={styles.taskCards}>{finished.map(taskCard)}</div>
      </details>}
    </>}
  </section></LocalizedTree>;
}

export default function WorkspaceFieldWorkScreen() {
  const { id } = useParams<{ id: string }>();
  const { locale, t } = useLocale();
  const dateFormat = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "long", timeZone: "UTC" });
  const today = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const [data, setData] = useState<PageResult<Program>>();
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<Selection>();
  const [receiving, setReceiving] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const selectedFrom = useRef<HTMLButtonElement | null>(null);
  const intake = data?.items.find((item) => item.id === receiving);

  function closeTool() {
    setSelection(undefined);
    setReceiving("");
    selectedFrom.current?.focus();
  }

  useEffect(() => {
    const controller = new AbortController();
    setSelection(undefined);
    setReceiving("");
    setData(undefined);
    setError("");
    api<PageResult<Program>>(`/api/campaigns/organization/${id}/assigned-work?page=${page}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [id, page, retry]);

  useEffect(() => {
    const surface = dialog.current;
    if (!surface) return;
    if ((selection || intake) && !surface.open) surface.showModal();
    else if (!selection && !intake && surface.open) surface.close();
  }, [selection, intake]);

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (data && hash.startsWith("activity-")) {
      const shift = document.getElementById(hash);
      const details = shift?.closest("details");
      if (details) details.open = true;
      shift?.scrollIntoView({ block: "start" });
    }
  }, [data]);

  const active = data?.items.filter(canUpdateProgress) ?? [];
  const other = data?.items.filter((program) => !canUpdateProgress(program)) ?? [];
  const base = `/organizations/${id}/manage/campaigns`;

  function programRow(program: Program) {
    const execution = `${base}/${program.id}/${program.canRunTeamActivities ? "team-execution" : "execution"}`;
    const hasActiveProgress = canUpdateProgress(program);
    return <tr key={program.id} role="row">
      <td className={work.programCell} role="cell">
        <h3>{program.title}</h3>
        {!!program.shifts.length && <details className={work.assignmentDetails}><summary>{t("Xem ca và nhóm được giao")} ({program.shifts.length})</summary>
          <div className={styles.workCards}>{program.shifts.map((shift, index) => <section
            className={`${styles.workCard} ${work.shift}`}
            id={program.shifts.findIndex((row) => row.activityId === shift.activityId) === index ? "activity-" + shift.activityId : undefined}
            key={shift.activityId + index}>
            <div className={work.badges}>
              <StatusPill tone="info">{shift.team}</StatusPill>
              {shift.cancelled ? <StatusPill tone="danger">Đã hủy</StatusPill> :
                shift.date === today && <StatusPill tone="positive">Hôm nay</StatusPill>}
            </div>
            <h4>{shift.activity}</h4>
            <ul className={styles.shiftDetails}>
              {shift.date && <li><WorkspaceIcon name="calendar" /> <time dateTime={shift.date}>{dateFormat.format(new Date(`${shift.date}T00:00:00Z`))}</time></li>}
              {(shift.start || shift.end) && <li><WorkspaceIcon name="clock" /> <span>{[shift.start?.slice(0, 5), shift.end?.slice(0, 5)].filter(Boolean).join(" – ")}</span></li>}
              {shift.location && <li><WorkspaceIcon name="pin" /> <span>{shift.location}</span></li>}
            </ul>
            {!!shift.groups.length && <div className={work.actions}>{shift.groups.map((group) =>
              <button key={group.id} type="button" className="secondary" aria-haspopup="dialog" onClick={(event) => {
                selectedFrom.current = event.currentTarget;
                setSelection({ program, shift, group });
              }}>{t(shift.cancelled || program.operationalWritesClosed ? "Xem nhiệm vụ" : "Quản lý nhiệm vụ")} · {group.name}</button>)}</div>}
          </section>)}</div>
        </details>}
      </td>
      <td role="cell">
        <StatusPill tone={hasActiveProgress ? "positive" : "neutral"}>
          {t(program.operationalWritesClosed ? "Đã khóa cập nhật" : hasActiveProgress ? "Có thể cập nhật tiến độ" : "Đã phân công")}
        </StatusPill>
      </td>
      <td role="cell">
        <div className={work.actions}>
          {(program.canRunTeamActivities || program.canRunActivities) && <Link className={hasActiveProgress ? "primary" : "secondary"}
            href={execution}>{t(hasActiveProgress ? "Mở lịch và cập nhật" : "Xem lịch và kết quả")}</Link>}
          {program.canReceiveGoods && <button type="button" className="secondary" aria-haspopup="dialog" onClick={(event) => {
            selectedFrom.current = event.currentTarget;
            setReceiving(program.id);
          }}>Tiếp nhận hiện vật</button>}
        </div>
      </td>
    </tr>;
  }

  function programTable(programs: Program[], heading: string) {
    return <div className={work.programTable}><table aria-labelledby={heading} role="table">
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Chương trình</th>
        <th scope="col" role="columnheader">Trạng thái</th>
        <th scope="col" role="columnheader">Thao tác</th>
      </tr></thead>
      <tbody role="rowgroup">{programs.map(programRow)}</tbody>
    </table></div>;
  }

  return <LocalizedTree><div className={styles.workDashboard}>
    <header className={styles.workPageHeading}><h1>Công việc của tôi</h1><p>Chọn chương trình để xem lịch, điểm danh hoặc cập nhật kết quả.</p></header>
    {error && <p className="notice error" role="alert">{error} <button type="button" className="quiet" onClick={() => setRetry((value) => value + 1)}>Tải lại</button></p>}
    {!data && !error && <WorkspaceLoading>Đang tải phân công…</WorkspaceLoading>}
    {data?.items.length === 0 && <WorkspaceEmpty title="Chưa có ca được phân công." detail="Ca và nhiệm vụ sẽ xuất hiện khi tổ chức công bố kế hoạch." icon="calendar" />}
    <dialog ref={dialog} className={work.toolDialog} aria-label={t(selection ? "Nhiệm vụ nhóm" : "Tiếp nhận hiện vật")} onClose={closeTool}>
      {selection && <TeamTasks key={`${selection.program.id}/${selection.shift.activityId}/${selection.group.id}`} {...selection} onClose={() => dialog.current?.close()} />}
      {intake && <><header className={work.programHeading}><div><h2>Tiếp nhận hiện vật</h2><p>{intake.title}</p></div>
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Đóng</button></header>
        <AssignedIntake campaignId={intake.id} readOnly={intake.operationalWritesClosed} /></>}
    </dialog>
    {active.length > 0 && <section className={work.programGroup} aria-labelledby="field-actionable">
      <h2 id="field-actionable">Chương trình đang phụ trách</h2>
      {programTable(active, "field-actionable")}
    </section>}
    {other.length > 0 && <section className={work.programGroup} aria-labelledby="field-other">
      <h2 id="field-other">{t(active.length ? "Phân công khác" : "Lịch và phân công")}</h2>
      {programTable(other, "field-other")}
    </section>}
    {data && data.totalCount > data.pageSize && <nav className={styles.workPagination} aria-label="Phân trang ca">
      <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button>
      <span>Trang {page}</span>
      <button className="secondary" disabled={page * data.pageSize >= data.totalCount} onClick={() => setPage(page + 1)}>Trang sau</button>
    </nav>}
  </div></LocalizedTree>;
}
