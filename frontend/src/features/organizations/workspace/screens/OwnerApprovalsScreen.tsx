"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import { ManagementAction, ManagementHeader } from "@/features/campaigns/management/components/ManagementFlow";
import flow from "@/features/campaigns/management/components/ManagementFlow.module.css";
import { useWorkspace } from "../WorkspaceContext";
import { WorkspaceEmpty, WorkspaceLoading } from "../components/WorkspaceUI";
import workspace from "../Workspace.module.css";
import styles from "./OwnerDashboardMetrics.module.css";

const kinds = {
  CONCEPT: ["Đề xuất chiến dịch", "Xét duyệt ý tưởng", "/workflow"],
  ASSIGNMENT: ["Phân công phụ trách", "Phân công nhân sự", "/workflow"],
  FINAL: ["Kế hoạch cuối", "Xem và duyệt kế hoạch", "/workflow"],
  EXTRA_DAY: ["Ngày hoạt động bổ sung", "Xem ngày bổ sung", "/workflow"],
  SCHEDULE: ["Đổi địa điểm trước khi bắt đầu", "Xử lý đề xuất", "/readiness#schedule-change"],
  PUBLICATION: ["Công bố chiến dịch", "Mở bước công bố", "/workflow"],
  START: ["Bắt đầu chương trình", "Kiểm tra sẵn sàng", "/readiness"],
  CLOSEOUT: ["Báo cáo tổng kết", "Duyệt tổng kết", "/execution/summary"],
  LIFECYCLE: ["Hoãn, mở lại hoặc hủy", "Mở hồ sơ", "/readiness"],
  INCIDENT: ["Sự cố khi triển khai", "Mở hồ sơ sự cố", "/readiness#incidents"],
} as const;

const states: Record<string, string> = {
  PENDING: "Đang chờ", HANDLED: "Đã xử lý", CHECK_REQUIRED: "Cần kiểm tra", APPROVE: "Đã duyệt",
  REJECT: "Đã từ chối", REQUEST_CHANGES: "Đã yêu cầu sửa", ASSIGNED: "Đã phân công", PUBLISHED: "Đã công bố",
  STARTED: "Đã bắt đầu", RECORDED: "Đã ghi nhận",
};
type Row = {
  id: string; campaignId: string; title: string; kind: keyof typeof kinds; state: string;
  requestedBy: string | null; requestedAt: string; resolvedAt: string | null; priority: string; canAct: boolean;
};
type Queue = PageResult<Row> & { pendingCount: number };
type Readiness = "ready" | "blocked" | "unavailable";
const priorities: Record<string, string> = { NORMAL: "Thông thường", HIGH: "Ưu tiên cao", OVERDUE: "Đã chờ từ 3 ngày" };

export default function OwnerApprovalsScreen() {
  const { data } = useWorkspace();
  const { t, locale } = useLocale();
  const [state, setState] = useState("PENDING");
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [oldestFirst, setOldestFirst] = useState(true);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [queue, setQueue] = useState<Queue>();
  const [readiness, setReadiness] = useState<Record<string, Readiness>>({});
  const [error, setError] = useState("");
  const root = `/organizations/${data.id}/manage/campaigns`;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), oldestFirst: String(oldestFirst), state });
    if (kind) query.set("kind", kind);
    if (search) query.set("search", search);
    setError("");
    setQueue(undefined);
    setReadiness({});
    api<Queue>(`/api/campaigns/organization/${data.id}/owner-approvals?${query}`, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setQueue(result);
        for (const row of result.items.filter(item => item.state === "CHECK_REQUIRED")) {
          api<{ ready: boolean; canStart: boolean; started: unknown }>(`/api/launch/campaigns/${row.campaignId}`, { signal: controller.signal })
            .then(view => {
              if (!controller.signal.aborted)
                setReadiness(previous => ({ ...previous, [row.id]: view.ready && view.canStart && !view.started ? "ready" : "blocked" }));
            })
            .catch(() => {
              if (!controller.signal.aborted) setReadiness(previous => ({ ...previous, [row.id]: "unavailable" }));
            });
        }
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [data.id, kind, state, search, oldestFirst, page, revision]);

  function elapsed(row: Row) {
    const milliseconds = (row.resolvedAt ? Date.parse(row.resolvedAt) : Date.now()) - Date.parse(row.requestedAt);
    const hours = Math.max(0, Math.floor(milliseconds / 3_600_000));
    if (row.resolvedAt) return date.format(new Date(row.resolvedAt));
    return hours >= 24 ? relative.format(-Math.floor(hours / 24), "day") : relative.format(-hours, "hour");
  }

  return <div className={workspace.workDashboard}>
    <ManagementHeader title="Trung tâm phê duyệt" description="Theo dõi yêu cầu cần quyết định và mở hồ sơ để xử lý." />
    <section className={workspace.workPanel} aria-label={t("Hàng đợi phê duyệt")}>
      <form className={styles.filters} onSubmit={event => { event.preventDefault(); setSearch(draft.trim()); setPage(1); }}>
        <label>Tên chiến dịch<input type="search" maxLength={200} value={draft} onChange={event => setDraft(event.target.value)} /></label>
        <label>Loại yêu cầu<select value={kind} onChange={event => { setKind(event.target.value); setPage(1); }}>
          <option value="">Tất cả</option>
          {Object.entries(kinds).map(([key, [label]]) => <option key={key} value={key}>{t(label)}</option>)}
        </select></label>
        <label>Trạng thái<select value={state} onChange={event => { setState(event.target.value); setPage(1); }}>
          <option value="PENDING">Đang chờ</option><option value="HANDLED">Đã xử lý</option>
        </select></label>
        <label>Sắp xếp<select value={String(oldestFirst)} onChange={event => { setOldestFirst(event.target.value === "true"); setPage(1); }}>
          <option value="true">Cũ nhất trước</option><option value="false">Mới nhất trước</option>
        </select></label>
        <button type="submit">Tìm kiếm</button>
      </form>
      {queue && <p role="status">{t("Yêu cầu đang chờ quyết định")} <strong>{queue.pendingCount}</strong></p>}
      {error && <p role="alert" className="notice error">{error} <button onClick={() => setRevision(value => value + 1)}>Tải lại</button></p>}
      {!queue && !error && <WorkspaceLoading>Đang tải công việc…</WorkspaceLoading>}
      {queue?.items.length === 0 && <WorkspaceEmpty compact title="Không có yêu cầu phù hợp." />}
      {!!queue?.items.length && <table className={flow.list}>
        <thead><tr><th scope="col">Chương trình</th><th scope="col">Loại yêu cầu</th><th scope="col">Người gửi</th>
          <th scope="col">Ngày gửi</th><th scope="col">{t(state === "HANDLED" ? "Ngày xử lý" : "Đã chờ")}</th>
          <th scope="col">Trạng thái</th><th scope="col">Mức ưu tiên</th><th scope="col">Việc tiếp theo</th></tr></thead>
        <tbody>{queue.items.map(row => {
          const [label, action, path] = kinds[row.kind];
          const detail = `${root}/${row.campaignId}`;
          const launch = readiness[row.id];
          const status = launch === "ready" ? "Sẵn sàng" : launch === "blocked" ? "Chưa đủ điều kiện" :
            launch === "unavailable" ? "Chưa xác minh được" : states[row.state];
          const next = launch === "ready" ? "Mở bước bắt đầu" : action;
          return <tr key={row.id}>
            <th scope="row">{row.title}</th><td>{t(label)}</td><td>{row.requestedBy ?? "—"}</td>
            <td><time dateTime={row.requestedAt}>{date.format(new Date(row.requestedAt))}</time></td>
            <td>{elapsed(row)}</td>
            <td><StatusPill tone={row.resolvedAt || launch === "ready" ? "neutral" : "warning"}>{t(status)}</StatusPill></td>
            <td>{t(priorities[row.priority])}</td>
            <td><div className={flow.rowActions}><Link href={detail}>{t("Mở hồ sơ")}</Link>
              {(row.canAct || row.state === "CHECK_REQUIRED") && <ManagementAction href={detail + path}>{t(next)}</ManagementAction>}
            </div></td>
          </tr>;
        })}</tbody>
      </table>}
      {queue && queue.totalCount > queue.pageSize && <nav className={workspace.workPagination} aria-label={t("Phân trang công việc")}>
        <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>{t("Trang")} {page}</span>
        <button className="secondary" disabled={page * queue.pageSize >= queue.totalCount} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </section>
  </div>;
}
