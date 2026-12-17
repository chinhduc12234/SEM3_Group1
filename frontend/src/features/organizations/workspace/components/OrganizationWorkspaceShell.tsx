"use client";

import Frame, { type DashboardNavItem } from "@/shared/dashboard/Frame";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import Protected from "@/features/auth/components/Protected";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api, ApiError } from "@/shared/api/api";
import { type Workspace, labelsForRoles } from "@/features/organizations/types/workspace";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { WorkspaceContext } from "../WorkspaceContext";
import { WorkspaceIcon, WorkspaceLoading, type WorkspaceIconName } from "./WorkspaceUI";

export default function OrganizationWorkspaceShell({ children }: { children: ReactNode }) {
  return <Protected><Shell>{children}</Shell></Protected>;
}

type Access = { data?: Workspace; error?: string };

function Shell({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const { id } = useParams<{ id: string }>();
  const path = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const scope = `${id}:${user?.id ?? ""}`;
  const [access, setAccess] = useState<{ scope: string; result: Access }>();
  const [error, setError] = useState("");
  const result = access?.scope === scope ? access.result : undefined;
  const data = result?.data;
  const root = `/organizations/${id}/manage`;

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await api<Workspace>(`/api/organizations/${id}/workspace`, { signal });
      if (signal?.aborted) return;
      setAccess({ scope, result: { data: result } });
      setError("");
    } catch (failure) {
      if (signal?.aborted) return;
      if (failure instanceof ApiError && (failure.status === 403 || failure.status === 404)) {
        setAccess({ scope, result: { error: failure.message } });
        return;
      }
      throw failure;
    }
  }, [id, scope]);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    reload(controller.signal).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [reload]);

  const roles = data?.roles ?? [];
  const owner = roles.includes("OWNER");
  const campaignManager = roles.includes("CAMPAIGN_MANAGER");
  const coordinator = roles.includes("VOLUNTEER_COORDINATOR");
  const finance = roles.includes("FINANCE_MANAGER");
  const memberOnly = !(owner || campaignManager || coordinator || finance);
  const volunteerAccessDenied = !!data && !coordinator &&
    (path === root + "/volunteers" || path.startsWith(root + "/volunteers/"));

  useEffect(() => {
    if (volunteerAccessDenied) router.replace(root);
  }, [volunteerAccessDenied, router, root]);

  function retry() {
    setError("");
    setAccess(undefined);
    reload().catch((failure: Error) => setError(failure.message));
  }

  const items: [string, string, WorkspaceIconName, string, boolean | undefined][] = [
    ["", "Tổng quan", "building", "Tổng quan", owner],
    ["/work", owner ? "Trung tâm phê duyệt" : "Việc của tôi", "work", "Vận hành", !memberOnly],
    ["/campaigns", "Chiến dịch và sự kiện", "flag", "Vận hành", owner || campaignManager],
    ["/operations", "Lịch và phân công", "operations", "Vận hành", coordinator],
    ["/volunteers", "Tình nguyện viên", "people", "Vận hành", coordinator],
    ["/volunteer-oversight", "Giám sát tình nguyện viên", "people", "Vận hành", owner],
    ["/calendar", "Lịch hoạt động tổ chức", "calendar", "Vận hành", owner],
    ["/field-work", memberOnly ? "Công việc của tôi" : "Việc được giao", "calendar", "Vận hành", roles.length > 0],
    ["/budget", "Ngân sách và quyên góp", "folder", "Tài chính", finance],
    ["/finance", "Giám sát tài chính", "folder", "Tài chính", owner],
    ["/reports", "Báo cáo", "file", "Tài chính", owner],
    ["/feed", "Bảng tin", "file", "Quản trị tổ chức", owner],
    ["/members", data?.canManageMembers ? "Nhân sự" : "Danh bạ nội bộ", "people", "Quản trị tổ chức", !!data],
    ["/profile", "Hồ sơ tổ chức", "building", "Quản trị tổ chức", data?.canEdit],
    ["/legal", "Pháp lý", "file", "Quản trị tổ chức", owner],
    ["/activity", "Nhật ký", "clock", "Quản trị tổ chức", owner],
    ["/feedback", "Phản hồi và khiếu nại", "inbox", "Quản trị tổ chức", owner || roles.includes("ORGANIZATION_MANAGER")],
    ["/notifications", "Thông báo", "inbox", "Khác", !!data],
    ["/account", "Tài khoản và bảo mật", "people", "Khác", owner],
  ];
  const links: DashboardNavItem[] = items.filter(([, , , , visible]) => visible)
    .map(([suffix, label, icon, group]) => ({ href: root + suffix, label, icon: <WorkspaceIcon name={icon} />, group }));
  const defaultHref = root + (memberOnly ? "/field-work" : "/work");
  const activeHref = links.find(({href}) => href === path || (href !== root && path.startsWith(href + "/")))?.href
    ?? (path === root && !owner ? defaultHref : undefined)
    ?? (memberOnly && /\/(?:team-execution|execution)$/.test(path) ? defaultHref : undefined);

  return <Frame root={root} activeHref={activeHref} organization={data?.profile.displayName}
    role={roles.length ? roles.map(role => t(labelsForRoles([role]))).join(" · ") : "Quản lý tổ chức"}
    accountHref={owner ? root + "/account" : false} links={links}>
    {(error || result?.error) && <div className="notice error" role="alert">
      {error || result?.error} <button type="button" className="quiet" onClick={retry}>{t("Tải lại")}</button>
    </div>}
    {!result && !error && <WorkspaceLoading>Đang tải không gian tổ chức…</WorkspaceLoading>}
    {data && !volunteerAccessDenied && <WorkspaceContext.Provider value={{ data, reload }}>
      {children}
    </WorkspaceContext.Provider>}
  </Frame>;
}
