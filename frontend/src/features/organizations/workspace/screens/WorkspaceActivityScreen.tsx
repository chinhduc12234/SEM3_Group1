"use client";
import { Timeline, Empty } from "antd";
import workspaceStyles from "@/features/organizations/workspace/Workspace.module.css";
import { useEffect, useState } from "react";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { useWorkspace } from "@/features/organizations/workspace/WorkspaceContext";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
const actions: Record<string, string> = {
  PUBLIC_PROFILE_UPDATED: "Cập nhật thông tin tổ chức",
  ORGANIZATION_IMAGE_UPDATED: "Cập nhật hình ảnh",
  MEMBER_INVITED: "Mời nhân sự",
  MEMBER_ROLES_UPDATED: "Cập nhật vai trò",
  MEMBER_SUSPENDED: "Khóa quyền thành viên",
  MEMBER_REACTIVATED: "Kích hoạt lại thành viên",
  INVITATION_ACCEPTED: "Chấp nhận lời mời",
  INVITATION_DECLINED: "Từ chối lời mời",
  INVITATION_REVOKED: "Đã thu hồi lời mời",
  LEGAL_CHANGE_REQUESTED: "Gửi yêu cầu pháp lý",
  LEGAL_CHANGE_APPROVED: "Chấp thuận thay đổi pháp lý",
  LEGAL_CHANGE_REJECTED: "Từ chối thay đổi pháp lý",
};
type Activity = { id: string; action: string; actorName: string; at: string };
export default function WorkspaceActivityScreen() {
  const { t, locale } = useLocale();
  const { data } = useWorkspace();
  const [result, setResult] = useState<PageResult<Activity> | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  useEffect(() => {
    if (data.canManageMembers)
      api<PageResult<Activity>>(
        `/api/organizations/${data.id}/workspace/activity?page=${page}`,
      )
        .then(setResult)
        .catch((ex) => setError(ex.message));
  }, [data.id, data.canManageMembers, page]);
  if (!data.canManageMembers)
    return (
      <LocalizedTree>
        <p className="notice">Bạn không có quyền xem nhật ký quản trị.</p>
      </LocalizedTree>
    );
  return (
    <LocalizedTree>
      <>
        <h1>Nhật ký hoạt động</h1>
        <section className="panel">
          {result?.items.length ? (
            <Timeline
              items={result.items.map((item) => ({
                key: item.id,
                color: "#00897d",
                content: (
                  <div>
                    <strong>
                      {t(actions[item.action] || "Cập nhật tổ chức")}
                    </strong>
                    <p translate="no">{item.actorName}</p>
                    <small>
                      {new Date(item.at).toLocaleString(
                        locale === "en" ? "en-GB" : "vi-VN",
                      )}
                    </small>
                  </div>
                ),
              }))}
            />
          ) : null}
          {result?.totalCount === 0 && (
            <Empty description={null}>Chưa có hoạt động quản trị.</Empty>
          )}
          {result && result.totalCount > 20 && (
            <div className={workspaceStyles.pagination}>
              <button
                className="secondary"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Trang trước
              </button>
              <span>Trang {page}</span>
              <button
                className="secondary"
                disabled={page * 20 >= result.totalCount}
                onClick={() => setPage(page + 1)}
              >
                Trang sau
              </button>
            </div>
          )}
        </section>
        {error && <p className="notice error">{error}</p>}
      </>
    </LocalizedTree>
  );
}
