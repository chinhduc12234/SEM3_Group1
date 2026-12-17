import { confirmAction } from "@/shared/ui/feedback";
import Link from "next/link";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import type { CampaignManagementModel } from "@/features/campaigns/management/hooks/useCampaignManagement";
import managementStyles from "@/features/campaigns/management/CampaignManagement.module.css";
import { campaignTypes } from "@/features/campaigns/types/campaigns";
import { formatCampaignDate } from "../../formatCampaignDate";
import PlanReadiness from "../review/PlanReadiness";

import CampaignStage, { campaignStageLabels } from "./CampaignStage";
import { ManagementAction } from "./ManagementFlow";
import flow from "./ManagementFlow.module.css";
import { managementNextAction } from "../managementNextAction";

type Props = Pick<
  CampaignManagementModel,
  | "actorId"
  | "assignedOnly"
  | "setAssignedOnly"
  | "deleteCampaign"
  | "busy"
  | "manager"
  | "campaignsPath"
  | "editCampaign"
  | "owner"
  | "page"
  | "pageSize"
  | "rows"
  | "search"
  | "setPage"
  | "setSearch"
  | "setStatusFilter"
  | "statusFilter"
  | "setTypeFilter"
  | "typeFilter"
>;

export default function CampaignList({
  actorId,
  assignedOnly,
  setAssignedOnly,
  busy,
  deleteCampaign,
  manager,
  campaignsPath,
  editCampaign,
  owner,
  page,
  pageSize,
  rows,
  search,
  setPage,
  setSearch,
  setStatusFilter,
  statusFilter,
  setTypeFilter,
  typeFilter,
}: Props) {
  const { t } = useLocale();
  const hasFilters = !!search || statusFilter !== "ALL" || typeFilter !== "ALL" || assignedOnly;

  return (
    <LocalizedTree>
      <section className={`panel ${managementStyles.campaignList}`}>
        <div data-ui="lead" className={managementStyles.campaignListHead}>
          <div>
            <h2>{assignedOnly ? "Chiến dịch được phân công" : "Danh sách chiến dịch"}</h2>
            <p>{assignedOnly ? "Các hồ sơ đang nằm trong phạm vi công việc của bạn." : "Tìm nhanh hồ sơ theo tên, loại hoặc trạng thái xử lý."}</p>
          </div>
          <span className={managementStyles.campaignCount}>
            {rows ? `${rows.totalCount.toLocaleString("vi-VN")} hồ sơ` : "Đang tải…"}
          </span>
        </div>
        <div data-ui="filters" className={managementStyles.campaignFilters} role="search" aria-label="Lọc chiến dịch">
            {(owner || manager) && <label className={managementStyles.campaignFilterField}>
              <span>Phạm vi</span>
              <select aria-label="Phạm vi hồ sơ" value={assignedOnly ? "assigned" : "all"}
              onChange={(e) => { setAssignedOnly(e.target.value === "assigned"); setPage(1); }}>
              <option value="all">Hồ sơ có quyền xem</option>
              <option value="assigned">Được phân công</option>
              </select>
            </label>}
            <label className={managementStyles.campaignFilterField}>
              <span>Loại hồ sơ</span>
              <select aria-label="Lọc theo loại hồ sơ" value={typeFilter}
              onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
              <option value="ALL">Tất cả loại hồ sơ</option>
              <option value="CAMPAIGN">{campaignTypes.CAMPAIGN}</option>
              <option value="EVENT">{campaignTypes.EVENT}</option>
              </select>
            </label>
            <label className={`${managementStyles.campaignFilterField} ${managementStyles.campaignSearch}`}>
              <span>Tìm kiếm</span>
              <input
              aria-label="Tìm kiếm chiến dịch"
              placeholder="Tìm kiếm chiến dịch..."
              maxLength={200}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            </label>
            <label className={managementStyles.campaignFilterField}>
              <span>Trạng thái</span>
              <select
              aria-label="Lọc trạng thái chiến dịch"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">Tất cả trạng thái</option>
              {Object.entries(campaignStageLabels).filter(([key]) => key !== "PENDING_REVIEW").map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
              </select>
            </label>
        </div>
        {!!rows?.items.length && <table className={flow.list} role="table">
          <thead role="rowgroup"><tr role="row"><th scope="col">Chương trình</th><th scope="col">Trạng thái</th><th scope="col">Ngày triển khai</th><th scope="col">Việc tiếp theo</th></tr></thead>
          <tbody role="rowgroup">{rows.items.map((campaign) => {
            const own = !!actorId && campaign.createdBy === actorId;
            const editableDraft = manager && own && ["DRAFT", "NEEDS_REVISION"].includes(campaign.status);
            const next = managementNextAction(campaign.status, { owner, manager, assigned: campaign.isAssigned, own }, campaign.legacyPublished, campaign.managementStage);
            const detail = `${campaignsPath}/${campaign.id}`;
            return <tr key={campaign.id} role="row">
              <th scope="row" role="rowheader">
                <Link href={detail}>{campaign.title || "Đề xuất chưa có tên"}</Link>
                <p className={flow.rowMeta}>{campaignTypes[campaign.campaignType]}{campaign.isAssigned ? " · " + t("Được phân công") : ""}</p>
              </th>
              <td role="cell"><CampaignStage {...campaign} />
                {owner && campaign.status === "PLANNING" && <PlanReadiness {...campaign} />}</td>
              <td role="cell">{campaign.startDate || campaign.endDate
                ? `${formatCampaignDate(campaign.startDate)} – ${formatCampaignDate(campaign.endDate)}` : "—"}</td>
              <td role="cell"><div className={flow.rowActions}>
                {editableDraft
                  ? <button type="button" className="primary" disabled={busy}
                    onClick={(event) => void editCampaign(campaign.id, event.currentTarget)}>Tiếp tục bản nháp</button>
                  : next ? <ManagementAction href={detail + next.suffix}>{t(!owner && next.suffix === "/readiness" ? "Kiểm tra sẵn sàng" : next.label)}</ManagementAction>
                    : <ManagementAction href={detail}>Xem hồ sơ</ManagementAction>}
                {manager && campaign.legacyPublished && <button type="button" className="quiet" aria-haspopup="dialog"
                  disabled={busy} onClick={(event) => void editCampaign(campaign.id, event.currentTarget)}>Chỉnh sửa</button>}
                {campaign.status === "PUBLISHED" && !campaign.legacyPublished &&
                  <Link href={`/chien-dich/${campaign.id}`}>Xem trang công khai</Link>}
                {editableDraft && campaign.status === "DRAFT" && <button type="button" className="quiet"
                  disabled={busy} onClick={async () => {
                    if (await confirmAction(t("Xóa bản nháp này?"), true)) void deleteCampaign(campaign.id);
                  }}>Xóa bản nháp</button>}
              </div></td>
            </tr>;
          })}</tbody>
        </table>}
        {!rows && <div className={managementStyles.campaignEmpty} role="status">
          <span className={managementStyles.campaignEmptyIcon} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none">
            <path d="M10.8 18.3a7.5 7.5 0 1 1 5.3-2.2m-.1-.1 4.5 4.5M7.1 10.5h6.2m-6.2 3.7h3.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg></span>
          <strong>Đang tải danh sách</strong>
          <p>Thông tin chiến dịch sẽ xuất hiện tại đây.</p>
        </div>}
        {rows?.items.length === 0 && <div className={managementStyles.campaignEmpty}>
          <span className={managementStyles.campaignEmptyIcon} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none">
            <path d="M10.8 18.3a7.5 7.5 0 1 1 5.3-2.2m-.1-.1 4.5 4.5M7.1 10.5h6.2m-6.2 3.7h3.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg></span>
          <strong>{hasFilters ? "Chưa tìm thấy hồ sơ phù hợp" : manager ? "Chưa có chiến dịch nào" : "Chưa có hồ sơ để hiển thị"}</strong>
          <p>{hasFilters
            ? "Thử đổi từ khóa hoặc bộ lọc để tìm hồ sơ khác."
            : "Khi có đề xuất mới, trạng thái và các bước tiếp theo sẽ được cập nhật tại đây."}</p>
          {hasFilters && <button className="secondary" type="button" onClick={() => {
            setSearch("");
            setAssignedOnly(false);
            setStatusFilter("ALL");
            setTypeFilter("ALL");
            setPage(1);
          }}>Xóa bộ lọc</button>}
          {!hasFilters && manager && <Link className="button" href={`${campaignsPath}/create`}>Tạo chiến dịch đầu tiên</Link>}
        </div>}
        <div className={managementStyles.campaignPagination}>
          <button className="secondary" disabled={busy || page === 1} onClick={() => setPage((p) => p - 1)}>
            Trước
          </button>
          <span>{rows?.totalCount ? `Trang ${page} · ${rows.totalCount.toLocaleString("vi-VN")} hồ sơ` : `Trang ${page}`}</span>
          <button
            className="secondary"
            disabled={busy || !rows || page * pageSize >= rows.totalCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Sau
          </button>
        </div>
      </section>
    </LocalizedTree>
  );
}
