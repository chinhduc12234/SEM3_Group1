"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useWorkspace } from "@/features/organizations/workspace/WorkspaceContext";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { campaignTypes, type Campaign } from "../types/campaigns";
import { formatCampaignDate } from "../formatCampaignDate";
import type { CampaignRow } from "./campaignManagement";
import CampaignOperationsPanel from "./operations/CampaignOperationsPanel";
import VolunteerManagementPanel from "./volunteers/VolunteerManagementPanel";
import CampaignBudgetPanel from "./budget/CampaignBudgetPanel";
import { BudgetStatus } from "./budget/CampaignBudgetSummary";
import OperationsStatusBadge from "./operations/OperationsStatusBadge";
import finance from "./budget/BudgetDashboard.module.css";
import ops from "./operations/OperationsDashboard.module.css";
import { WorkspaceEmpty, WorkspaceLoading } from "@/features/organizations/workspace/components/WorkspaceUI";
import { ManagementAction, ManagementHeader } from "./components/ManagementFlow";
import flow from "./components/ManagementFlow.module.css";
import CampaignStage, { campaignStageLabels } from "./components/CampaignStage";

const departments = {
  operations: { role: "VOLUNTEER_COORDINATOR", title: "Lịch và phân công", roleLabel: "Quản lý vận hành", list: "Danh sách vận hành" },
  volunteers: { role: "VOLUNTEER_COORDINATOR", title: "Tình nguyện viên", roleLabel: "Điều phối tình nguyện", list: "Danh sách chiến dịch tình nguyện" },
  budget: { role: "FINANCE_MANAGER", title: "Ngân sách", roleLabel: "Quản lý tài chính", list: "Danh sách ngân sách" },
} as const;

export default function CampaignDepartmentScreen({ workspace = "operations" }: { workspace?: keyof typeof departments }) {
  const { id, campaignId } = useParams<{ id: string; campaignId?: string }>();
  const { data } = useWorkspace();
  const { user } = useAuth();
  const actorId = user?.id;
  const department = departments[workspace];
  const isVolunteerWorkspace = workspace === "volunteers";
  const canOpen = data.roles.includes(department.role);
  const root = `/organizations/${id}/manage`;
  const workspacePath = `${root}/${workspace}`;
  const [campaign, setCampaign] = useState<Campaign>();
  const [list, setList] = useState<PageResult<CampaignRow>>();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("PUBLISHED");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!canOpen) return;
    const controller = new AbortController();
    setError("");
    const signal = controller.signal;
    if (campaignId) {
      setCampaign(undefined);
      api<Campaign>(`/api/campaigns/${encodeURIComponent(campaignId)}/manage`, { signal }).then((result) => {
        if (signal.aborted) return;
        if (result.organizationId !== id) throw new Error("Hồ sơ không thuộc tổ chức này.");
        const canOpenRecord = ["PLANNING", "PENDING_FINAL_REVIEW", "FINAL_APPROVED", "FINAL_REJECTED"].includes(result.status) ||
          (result.status === "PUBLISHED" && !!result.finalSubmissionId);
        if (!canOpenRecord || !result.assignments.some((assignment) =>
          assignment.userId === actorId && assignment.role === department.role))
          throw new Error("Bạn chưa được phân công phụ trách phần này của hồ sơ.");
        setCampaign(result);
      }).catch((e: Error) => { if (!signal.aborted) setError(e.message); });
    } else {
      setList(undefined);
      const query = new URLSearchParams({ assignedRole: department.role, page: String(page), pageSize: "10" });
      query.set(status === "PUBLISHED" ? "status" : "stage", status);
      api<PageResult<CampaignRow>>(`/api/campaigns/organization/${id}?${query}`, { signal }).then((result) => {
        if (!signal.aborted) setList(result);
      }).catch((e: Error) => { if (!signal.aborted) setError(e.message); });
    }
    return () => controller.abort();
  }, [id, campaignId, canOpen, actorId, department, page, status, workspace, retry]);

  if (!canOpen) return <LocalizedTree>
    <p className="notice">Bạn cần quyền {department.roleLabel} để mở mục này.</p>
  </LocalizedTree>;

  const budget = workspace === "budget";
  const published = campaign?.status === "PUBLISHED";
  const title = campaign?.title ?? department.title;
  const description = budget
    ? published ? "Ghi chi thực tế, xử lý đề nghị chi và theo dõi quyên góp."
      : "Lập dự toán, xác nhận nguồn vốn và thiết lập phương thức tiếp nhận."
    : isVolunteerWorkspace ? "Chọn nhóm để xem thành viên hoặc mở hồ sơ cần duyệt."
      : "Xem hoạt động theo ngày hoặc mở hồ sơ tình nguyện để kiểm tra từng nhóm.";
  function nextLabel(row: CampaignRow) {
    if (row.managementStage === "CLOSED" || row.managementStage === "CLOSEOUT_REVIEW")
      return budget ? "Xem ngân sách đã chốt" : "Xem hồ sơ";
    if (row.status === "PLANNING")
      return budget ? "Lập dự toán" : isVolunteerWorkspace ? "Cấu hình nhóm tình nguyện" : "Lập lịch và phân công";
    if (row.status !== "PUBLISHED") return "Xem hồ sơ";
    if (budget) return row.managementStage === "RECRUITING" ? "Theo dõi quyên góp" : "Xem và ghi chi thực tế";
    return isVolunteerWorkspace ? "Quản lý tình nguyện viên" : "Xem lịch, đội và nhóm";
  }

  return <LocalizedTree>
    <div className={budget ? finance.dashboard : ops.dashboard}>
      <ManagementHeader title={title} description={description} context={campaign && <>
        <span>{campaignTypes[campaign.campaignType]}</span><CampaignStage {...campaign} /></>}
        back={campaignId ? { href: isVolunteerWorkspace ? workspacePath : `${root}/work`,
          label: isVolunteerWorkspace ? department.list : "Việc của tôi" } : undefined}>
        {published && workspace === "operations" && <ManagementAction href={`${root}/volunteers/${campaign.id}`}>Mở danh sách tình nguyện</ManagementAction>}
        {published && !isVolunteerWorkspace && <Link href={`${root}/campaigns/${campaign.id}/readiness`}>Kiểm tra sẵn sàng</Link>}
        {isVolunteerWorkspace && campaign && <Link href={`${root}/operations/${campaign.id}`}>Quay lại lịch và phân công</Link>}
      </ManagementHeader>
      {error && <p className="notice error" role="alert">{error} <button type="button" className="quiet"
        onClick={() => setRetry((value) => value + 1)}>Tải lại</button></p>}
      {campaignId ? campaign ? budget ? <CampaignBudgetPanel key={campaign.id} campaign={campaign} />
        : isVolunteerWorkspace && published ? <div data-ui="surface" className={ops.surface}><VolunteerManagementPanel key={campaign.id} campaignId={campaign.id} /></div>
          : <CampaignOperationsPanel key={campaign.id} campaign={campaign} groupsOnly={isVolunteerWorkspace} />
        : !error && <WorkspaceLoading>Đang tải hồ sơ…</WorkspaceLoading>
        : <section data-ui="surface" className={budget ? finance.surface : ops.surface} aria-labelledby="department-programs">
          <header className={ops.listHeader}>
            <div><h2 id="department-programs">Chương trình được phân công</h2>
              {list && <p role="status">{list.totalCount} hồ sơ</p>}</div>
            <label>Trạng thái hồ sơ
              <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
                <option value="PUBLISHED">Tất cả chương trình công khai</option>
                {["PLANNING", "PENDING_FINAL_REVIEW", "FINAL_APPROVED", "RECRUITING", "RUNNING", "SUMMARIZING", "CLOSEOUT_REVIEW", "CLOSED"]
                  .map((stage) => <option value={stage} key={stage}>{campaignStageLabels[stage]}</option>)}
              </select>
            </label>
          </header>
          {!list && !error && <WorkspaceLoading>Đang tải hồ sơ…</WorkspaceLoading>}
          {list?.items.length === 0 && <WorkspaceEmpty compact title="Chưa có hồ sơ được phân công ở trạng thái này." icon="folder" />}
          {!!list?.items.length && <table className={flow.list} role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col">Chương trình</th><th scope="col">Ngày triển khai</th>
              <th scope="col">Trạng thái</th><th scope="col">Việc tiếp theo</th></tr></thead>
            <tbody role="rowgroup">{list.items.map((row) => <tr role="row" key={row.id}>
              <th scope="row" role="rowheader">{row.title}<p className={flow.rowMeta}>{campaignTypes[row.campaignType]}</p></th>
              <td role="cell">{row.startDate && row.endDate ? `${formatCampaignDate(row.startDate)} – ${formatCampaignDate(row.endDate)}` : "—"}</td>
              <td role="cell"><CampaignStage {...row} />
                {row.status === "PLANNING" && (budget ? <BudgetStatus confirmedAt={row.budgetConfirmedAt} needsReview={row.budgetNeedsReview} />
                  : <OperationsStatusBadge confirmedAt={row.operationsConfirmedAt} />)}</td>
              <td role="cell"><ManagementAction href={`${workspacePath}/${row.id}`}>{nextLabel(row)}</ManagementAction></td>
            </tr>)}</tbody>
          </table>}
          {list && list.totalCount > list.pageSize && <div className={ops.actions}>
            <button type="button" className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Trước</button>
            <span>Trang {page}</span>
            <button type="button" className="secondary" disabled={page * list.pageSize >= list.totalCount} onClick={() => setPage(page + 1)}>Sau</button>
          </div>}
        </section>}
    </div>
  </LocalizedTree>;
}
