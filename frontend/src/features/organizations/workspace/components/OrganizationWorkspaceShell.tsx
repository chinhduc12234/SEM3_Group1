"use client";
import workspaceStyles from "@/features/organizations/workspace/Workspace.module.css";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import Protected from "@/features/auth/components/Protected";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api, ApiError } from "@/shared/api/api";
import { Workspace, labelsForRoles } from "@/features/organizations/types/workspace";
import NotificationBell from "@/features/notifications/components/NotificationBell";
import { LanguageSwitch } from "@/shared/i18n/LanguageSwitch";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { WorkspaceContext } from "../WorkspaceContext";
import { WorkspaceIcon, type WorkspaceIconName } from "./WorkspaceUI";

export default function OrganizationWorkspaceShell({ children }: { children: ReactNode }) {
  return (
    <Protected>
      <Shell>{children}</Shell>
    </Protected>
  );
}
function Shell({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const { id } = useParams<{ id: string }>();
  const path = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const scope = `${id}:${user?.id ?? ""}`;
  const [loaded, setLoaded] = useState<{ scope: string; data: Workspace } | null>(null);
  const data = loaded?.scope === scope ? loaded.data : null;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigationButton = useRef<HTMLButtonElement>(null);
  const root = `/organizations/${id}/manage`;
  const isVolunteerPage = path === `${root}/volunteers` || path.startsWith(`${root}/volunteers/`);
  const isMemberOnly = !!data && !data.roles.some((role) =>
    ["OWNER", "CAMPAIGN_MANAGER", "VOLUNTEER_COORDINATOR", "FINANCE_MANAGER"].includes(role),
  );
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await api<Workspace>(`/api/organizations/${id}/workspace`, { signal });
      if (signal?.aborted) return;
      setLoaded({ scope, data: result });
      setError("");
    } catch (failure) {
      if (signal?.aborted) return;
      if (failure instanceof ApiError && (failure.status === 403 || failure.status === 404)) {
        setLoaded(null);
        setError("");
        router.replace("/");
        return;
      }
      throw failure;
    }
  }, [id, router, scope]);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    reload(controller.signal).catch((ex) => { if (!controller.signal.aborted) setError(ex.message); });
    return () => controller.abort();
  }, [reload]);
  const isOwner = data?.roles.includes("OWNER");
  const isCoordinator = data?.roles.includes("VOLUNTEER_COORDINATOR");
  const volunteerAccessDenied = !!data && isVolunteerPage && !isCoordinator;
  useEffect(() => {
    if (volunteerAccessDenied) router.replace("/");
  }, [router, volunteerAccessDenied]);

  function retryWorkspace() {
    setError("");
    reload().catch((ex) => setError(ex.message));
  }

  if (!data || volunteerAccessDenied) return (
    <main className={workspaceStyles.content}>
      {error ? <div className="notice error" role="alert">
        {error} <button type="button" className="quiet" onClick={retryWorkspace}>{t("Tải lại")}</button>
      </div> : <p role="status">{t("Đang tải không gian tổ chức…")}</p>}
    </main>
  );
  const navItems: [string, string, WorkspaceIconName, boolean | undefined][] = [
    ["", "Tổng quan", "building", isOwner],
    ["/work", isOwner ? "Trung tâm phê duyệt" : "Việc của tôi", "work", !!data && !isMemberOnly],
    ["/campaigns", "Chiến dịch và sự kiện", "folder",
      isOwner || data?.roles.includes("CAMPAIGN_MANAGER")],
    ["/feed", "Bảng tin", "file", isOwner],
    ["/operations", "Lịch và phân công", "operations", isCoordinator],
    ["/volunteers", "Tình nguyện viên", "people", isCoordinator],
    ["/volunteer-oversight", "Giám sát tình nguyện viên", "people", isOwner],
    ["/budget", "Ngân sách và quyên góp", "folder", data?.roles.includes("FINANCE_MANAGER")],
    ["/finance", "Giám sát tài chính", "folder", isOwner],
    ["/field-work", isMemberOnly ? "Công việc của tôi" : "Việc được giao", "calendar", !!data?.roles.length],
    ["/members", data?.canManageMembers ? "Nhân sự" : "Danh bạ nội bộ", "people", true],
    ["/profile", "Hồ sơ tổ chức", "building", data?.canEdit],
    ["/legal", "Pháp lý", "file", isOwner],
    ["/activity", "Nhật ký", "clock", isOwner],
    ["/calendar", "Lịch hoạt động tổ chức", "calendar", isOwner],
    ["/feedback", "Phản hồi và khiếu nại", "file", isOwner || data.roles.includes("ORGANIZATION_MANAGER")],
    ["/reports", "Báo cáo", "file", isOwner],
    ["/notifications", "Thông báo", "file", isOwner],
    ["/account", "Tài khoản và bảo mật", "people", isOwner],
  ];
  const visibleItems = navItems.filter(([, , , visible]) => visible);
  const administrationOrder = ["", "/work", "/campaigns", "/finance", "/volunteer-oversight", "/members", "/calendar", "/reports",
    "/feed", "/feedback", "/field-work", "/operations", "/volunteers", "/budget"];
  const systemOrder = ["/profile", "/legal", "/activity", "/notifications", "/account"];
  const currentSection = navItems.find(([suffix, , , visible]) =>
    visible && (path === root + suffix || (suffix && path.startsWith(root + suffix + "/")) ||
      (path === root && !isOwner && suffix === (isMemberOnly ? "/field-work" : "/work")) ||
      (isMemberOnly && suffix === "/field-work" && path.startsWith(root + "/campaigns/") &&
        (path.endsWith("/team-execution") || path.endsWith("/execution")))));
  const sectionLabel = path === root + "/notifications" ? "Thông báo" : currentSection?.[1];
  const initials = user?.fullName?.trim().split(/\s+/).slice(-2).map((part) => part.charAt(0)).join("").toUpperCase();
  const fieldTimeline = isMemberOnly && path.startsWith(root + "/campaigns/") && path.endsWith("/team-execution");
  function navLink([suffix, label, icon]: (typeof navItems)[number]) {
    return <Link key={suffix} href={root + suffix} aria-current={currentSection?.[0] === suffix ? "page" : undefined}
      onNavigate={() => setNavigationOpen(false)}>
      <WorkspaceIcon name={icon} /><span>{t(label)}</span>
    </Link>;
  }

  if (fieldTimeline) return (
    <div className="ga-dashboard">
      <main className={workspaceStyles.fieldTimeline} data-ow-content="">
        <WorkspaceContext.Provider value={{ data, reload }}>
          <LocalizedTree>{children}</LocalizedTree>
        </WorkspaceContext.Provider>
      </main>
    </div>
  );

  return (
    <div className={`${workspaceStyles.shell} ga-dashboard`} data-ow-shell="">
      <aside className={workspaceStyles.sidebar} data-navigation-open={navigationOpen} onKeyDown={(event) => {
        if (event.key === "Escape" && navigationOpen && navigationButton.current?.getClientRects().length) {
          setNavigationOpen(false);
          navigationButton.current.focus();
        }
      }}>
        <div className={`ga-logo ${workspaceStyles.brand}`}>
          <img className="ga-logo-image" src="/giveaid-logo-transparent.png" alt="Give-AID" />
        </div>
        <div className={workspaceStyles.organization}>
          <p className="eyebrow">{t("KHÔNG GIAN TỔ CHỨC")}</p>
          <h2>{data.profile.displayName ? <span translate="no">{data.profile.displayName}</span> : t("Tổ chức của bạn")}</h2>
          <p className={workspaceStyles.role}>
            {data ? t(labelsForRoles(data.roles) || "Giám sát hệ thống") : t("Đang kiểm tra quyền…")}
          </p>
        </div>
        <button ref={navigationButton} type="button" className={`${workspaceStyles.navigationToggle} quiet`}
          aria-expanded={navigationOpen} aria-controls="workspace-navigation workspace-sidebar-actions"
          onClick={() => setNavigationOpen((open) => !open)}>
          <WorkspaceIcon name={navigationOpen ? "close" : "menu"} />
          {t(navigationOpen ? "Đóng điều hướng" : "Mở điều hướng")}
        </button>
        <nav id="workspace-navigation" aria-label={t("Quản lý tổ chức")}>
          {isOwner ? ([[administrationOrder, "Quản trị"], [systemOrder, "Hệ thống"]] as const).map(([routes, label]) =>
            <div key={label} className={workspaceStyles.navigationGroup} role="group" aria-label={t(label)}>
              <span aria-hidden="true">{t(label)}</span>
              {routes.map(route => visibleItems.find(item => item[0] === route)).map(item => item && navLink(item))}
            </div>) : visibleItems.map(navLink)}
        </nav>
        <div id="workspace-sidebar-actions" className={workspaceStyles.sidebarFooter}>
          <LanguageSwitch />
          <button
            className="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await logout();
                router.replace("/login");
              } catch (ex) {
                setError((ex as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <WorkspaceIcon name="logout" />{t("Đăng xuất")}
          </button>
        </div>
      </aside>
      <div className={workspaceStyles.main}>
        <header className={workspaceStyles.topbar}>
          <div className={workspaceStyles.breadcrumb}>
            <span>{t("Quản lý tổ chức")}</span>
            {sectionLabel && <><span aria-hidden="true">/</span><strong>{t(sectionLabel)}</strong></>}
          </div>
          <div className={workspaceStyles.workspaceActions}>
            <NotificationBell href={`${root}/notifications`} />
            {user?.fullName && (isOwner
              ? <Link className={workspaceStyles.workspaceUser} href={`${root}/account`}>
                <span aria-hidden="true">{initials}</span><strong translate="no">{user.fullName}</strong>
              </Link>
              : <span className={workspaceStyles.workspaceUser} title={user.fullName} translate="no">
                <span aria-hidden="true">{initials}</span><strong translate="no">{user.fullName}</strong>
              </span>)}
          </div>
        </header>
        <main className={workspaceStyles.content} data-ow-content="">
          {error && (
            <div className="notice error" role="alert">
              {error}{" "}
              <button
                className="quiet"
                onClick={retryWorkspace}
              >
                {t("Tải lại")}
              </button>
            </div>
          )}
          <WorkspaceContext.Provider value={{ data, reload }}>
            <LocalizedTree>{children}</LocalizedTree>
          </WorkspaceContext.Provider>
        </main>
      </div>
    </div>
  );
}
