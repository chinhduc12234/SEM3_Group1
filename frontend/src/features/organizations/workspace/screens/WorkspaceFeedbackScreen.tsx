"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ConfirmManagementForm, ManagementHeader } from "@/features/campaigns/management/components/ManagementFlow";
import { feedbackCategories, feedbackStates, type Feedback } from "../../types/feedback";
import { useWorkspace } from "../WorkspaceContext";
import { WorkspaceEmpty, WorkspaceLoading } from "../components/WorkspaceUI";
import workspace from "../Workspace.module.css";

export default function WorkspaceFeedbackScreen() {
  const { data } = useWorkspace();
  const { t } = useLocale();
  const owner = data.roles.includes("OWNER");
  const allowed = owner || data.roles.includes("ORGANIZATION_MANAGER");
  const [state, setState] = useState("");
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<PageResult<Feedback>>();
  const [assignees, setAssignees] = useState<{ userId: string; name: string }[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const path = `/api/organizations/${data.id}/workspace/feedback`;

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    setError("");
    if (owner) api<typeof assignees>(path + "/assignees", { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setAssignees(value); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [allowed, owner, path]);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page) });
    if (state) query.set("state", state);
    setQueue(undefined);
    api<PageResult<Feedback>>(`${path}?${query}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setQueue(value); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [allowed, path, page, state, revision]);

  async function update(form: HTMLFormElement, row: Feedback, action: "assign" | "resolve") {
    const fields = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(`${path}/${row.id}/${action}`, { method: "PUT", body: JSON.stringify({ ...fields, version: row.version }) });
      form.reset();
      setRevision(value => value + 1);
      setMessage("Đã cập nhật phản hồi.");
    } catch (failure) {
      setError((failure as Error).message);
      if (failure instanceof ApiError && failure.status === 409) setRevision(value => value + 1);
    } finally { setBusy(false); }
  }

  if (!allowed) return <WorkspaceEmpty title="Bạn không có quyền xem phản hồi của tổ chức." />;
  return <div className={workspace.workDashboard}>
    <ManagementHeader title={t("Phản hồi và khiếu nại")} />
    <section className={workspace.workPanel}>
      <label>{t("Trạng thái")}<select value={state} onChange={event => { setState(event.target.value); setPage(1); }}>
        <option value="">{t("Tất cả")}</option>
        {Object.entries(feedbackStates).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
      </select></label>
      {error && <p role="alert" className="notice error">{t(error)}</p>}
      {message && <p role="status" className="notice success">{t(message)}</p>}
      {!queue && !error && <WorkspaceLoading>{t("Đang tải phản hồi…")}</WorkspaceLoading>}
      {queue?.items.length === 0 && <WorkspaceEmpty compact title="Chưa có phản hồi phù hợp." />}
      {queue?.items.map(row => <details key={row.id}>
        <summary>{row.subject} · {t(feedbackStates[row.state])}</summary>
        <p>{t(feedbackCategories[row.category])}</p>
        <p>{row.description}</p>
        {row.resolution && <p><strong>{t("Kết quả xử lý")}</strong> {row.resolution}</p>}
        {row.state !== "RESOLVED" && owner && <form className="form" onSubmit={event => {
          event.preventDefault();
          void update(event.currentTarget, row, "assign");
        }}>
          <label>{t("Loại phản hồi")}<select name="category" defaultValue={row.category} required>
            {Object.entries(feedbackCategories).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
          </select></label>
          <label>{t("Người phụ trách")}<select name="userId" defaultValue={row.assignedTo ?? ""} required>
            <option value="">{t("Chọn người phụ trách")}</option>
            {assignees.map(item => <option key={item.userId} value={item.userId}>{item.name}</option>)}
          </select></label>
          <button disabled={busy || !assignees.length}>{t("Lưu phân công")}</button>
        </form>}
        {row.state === "IN_PROGRESS" && <ConfirmManagementForm className="form" label="Hoàn tất xử lý"
          description="Kết quả sẽ hiển thị trong hồ sơ của người phản hồi."
          disabled={busy} onConfirm={form => void update(form, row, "resolve")}>
          <label>{t("Kết quả gửi cho người phản hồi")}<textarea name="resolution" required minLength={10} maxLength={2000} /></label>
        </ConfirmManagementForm>}
      </details>)}
      {queue && queue.totalCount > queue.pageSize && <nav className={workspace.workPagination} aria-label={t("Phân trang phản hồi")}>
        <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>{t("Trang trước")}</button>
        <button className="secondary" disabled={page * queue.pageSize >= queue.totalCount} onClick={() => setPage(page + 1)}>{t("Trang sau")}</button>
      </nav>}
    </section>
  </div>;
}
