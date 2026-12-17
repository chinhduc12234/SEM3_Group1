"use client";
import { confirmAction, toast } from "@/shared/ui/feedback";
import notificationsStyles from "./NotificationInbox.module.css";
import { useContext, useEffect, useState } from "react";
import Image from "next/image";
import { DashboardHeading } from "@/shared/dashboard/DashboardUI";
import { useRouter } from "next/navigation";
import Protected from "@/features/auth/components/Protected";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import { useNotifications } from "@/features/notifications/components/NotificationProvider";
import type { InboxItem, InboxPage } from "@/features/notifications/types";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import { WorkspaceContext } from "@/features/organizations/workspace/WorkspaceContext";

import { inboxDestination } from "./inboxDestination";

const filters = [
  { value: "all", label: "Tất cả" },
  { value: "unread", label: "Chưa đọc" },
  { value: "read", label: "Đã đọc" },
] as const;
type InboxFilter = (typeof filters)[number]["value"];

function actionLabel(destination: string) {
  if (destination.startsWith("/account/participation/")) return "Xem lịch nhóm";
  if (destination.includes("/manage/budget/")) return "Xem ngân sách";
  if (destination.endsWith("/team-execution") || destination.endsWith("/execution")) return "Xem lịch và tiến độ";
  if (destination.endsWith("/execution/summary")) return "Xem tổng kết";
  if (destination.endsWith("/field-work")) return "Xem việc được giao";
  return "Xem chi tiết";
}

export default function NotificationInboxScreen({ dashboard = false }: { dashboard?: boolean }) {
  return (
    <Protected>
      <Inbox dashboard={dashboard} />
    </Protected>
  );
}
function Inbox({ dashboard }: { dashboard: boolean }) {
  const { user } = useAuth();
  const workspace = useContext(WorkspaceContext);
  const { t, locale } = useLocale();
  const router = useRouter();
  const { revision, connected, pushEnabled, pushOptIn, pushState, busy, enablePush, disablePush, refresh } =
    useNotifications();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [loaded, setLoaded] = useState<{ key: string; data: InboxPage } | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pushAction, setPushAction] = useState<"enable" | "disable" | null>(null);
  const listKey = `${user?.id ?? ""}:${filter}:${page}`;
  const result = loaded?.key === listKey ? loaded.data : null;
  const ownerWorkspace = !!workspace?.data.roles.includes("OWNER");
  const visibleItems = result?.items.filter((item) =>
    !(ownerWorkspace && item.kind === "DONATION_CONFIRMED"),
  ) ?? [];
  const hiddenUnreadCount = result?.items.filter((item) =>
    ownerWorkspace && item.kind === "DONATION_CONFIRMED" && !item.readAt,
  ).length ?? 0;
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ page: String(page) });
    if (filter === "unread") query.set("unread", "true");
    if (filter === "read") query.set("readOnly", "true");
    api<InboxPage>(`/api/notifications?${query}`)
      .then((data) => {
        if (active) {
          const lastPage = Math.max(1, Math.ceil(data.totalCount / data.pageSize));
          if (page > lastPage) {
            setPage(lastPage);
            return;
          }
          setLoaded({ key: listKey, data });
          setError("");
        }
      })
      .catch((ex) => {
        if (active) setError(ex.message);
      });
    return () => {
      active = false;
    };
  }, [page, filter, revision, listKey]);
  function destinationFor(item: InboxItem) {
    const destination = inboxDestination(item);
    if (workspace && destination && !/^\/organizations\/[0-9a-f-]{36}\/manage(?:[/?#]|$)/i.test(destination)) return null;
    return destination;
  }

  async function open(item: InboxItem) {
    setWorking(true);
    setError("");
    try {
      await api(`/api/notifications/${item.id}/read`, { method: "PUT" });
      const destination = destinationFor(item);
      if (destination) router.push(destination);
      void refresh();
    } catch (ex) {
      toast.error((ex as Error).message);
      setError((ex as Error).message);
    } finally {
      setWorking(false);
    }
  }
  async function readAll() {
    if (!result) return;
    setWorking(true);
    setError("");
    try {
      await api("/api/notifications/read-all", {
        method: "PUT",
        body: JSON.stringify({ through: result.asOf }),
      });
      toast.success(t("Đã đánh dấu tất cả đã đọc."));
      await refresh();
    } catch (ex) {
      toast.error((ex as Error).message);
      setError((ex as Error).message);
    } finally {
      setWorking(false);
    }
  }
  async function deleteItem(item: InboxItem) {
    if (!await confirmAction(t("Bạn có muốn xóa thông báo này?"), true)) return;
    setWorking(true);
    setError("");
    try {
      await api(`/api/notifications/${item.id}`, { method: "DELETE" });
      setLoaded((current) => {
        if (!current?.data.items.some((entry) => entry.id === item.id)) return current;
        return {
          key: current.key,
          data: {
            ...current.data,
            items: current.data.items.filter((entry) => entry.id !== item.id),
            totalCount: current.data.totalCount - 1,
            unreadCount: Math.max(0, current.data.unreadCount - (item.readAt ? 0 : 1)),
          },
        };
      });
      toast.success(t("Đã xóa thông báo."));
      await refresh();
    } catch (ex) {
      toast.error((ex as Error).message);
      setError((ex as Error).message);
    } finally {
      setWorking(false);
    }
  }
  async function togglePush() {
    const action = pushEnabled ? "disable" : "enable";
    setPushAction(action);
    try {
      await (action === "enable" ? enablePush() : disablePush());
    } finally {
      setPushAction(null);
    }
  }
  async function reloadInbox() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  const inboxLabels = <div className={notificationsStyles.inboxLabels}>
    {result && <StatusPill tone={result.unreadCount > hiddenUnreadCount ? "info" : "neutral"}>{Math.max(0, result.unreadCount - hiddenUnreadCount)} chưa đọc</StatusPill>}
    {result && !connected && <span className={notificationsStyles.connectionStatus}>Đang kết nối lại. Bạn vẫn có thể tải lại danh sách.</span>}
  </div>;
  const markRead = <button className="secondary" onClick={readAll}
    disabled={working || !result || result.unreadCount <= hiddenUnreadCount}>
    Đánh dấu tất cả đã đọc
  </button>;
  return (
    <LocalizedTree>
      <section data-ui="inbox" data-dashboard-inbox={dashboard ? "" : undefined} className={notificationsStyles.inbox}>
        {dashboard
          ? <DashboardHeading title="Thông báo" description={inboxLabels} actions={markRead} />
          : <div data-ui="hero" className={notificationsStyles.inboxHero}>
            <div><h1>Thông báo</h1>{inboxLabels}</div>
            {markRead}
          </div>}
        <div className={notificationsStyles.toolbar}>
          <div className={notificationsStyles.actions}>
            <div data-ui="tabs" className={notificationsStyles.filters} role="group" aria-label={t("Lọc thông báo")}>
              {filters.map(({ value, label }) => (
                <button key={value} type="button" aria-pressed={filter === value}
                  onClick={() => {
                    setError("");
                    setFilter(value);
                    setPage(1);
                  }}>
                  {t(label)}
                </button>
              ))}
            </div>
            <button className={notificationsStyles.reloadButton} type="button" onClick={() => void reloadInbox()}
              aria-label="Tải lại thông báo" title="Tải lại" aria-busy={refreshing} disabled={refreshing}>
              <Image className={refreshing ? notificationsStyles.spinning : undefined} src="/images/refresh-gold.png"
                width={28} height={28} alt="" aria-hidden="true" />
            </button>
          </div>
          <div className={notificationsStyles.pushControls}>
            {pushOptIn && !pushEnabled && (
              <button type="button" className="secondary" disabled={busy} onClick={disablePush}>
                {t("Tắt thông báo")}
              </button>
            )}
            <button
              type="button"
              className={notificationsStyles.pushBell}
              aria-label={t("Thông báo trên trình duyệt")}
              aria-pressed={pushAction ? pushAction === "enable" : pushEnabled}
              aria-busy={busy || pushAction !== null}
              title={t(busy || pushAction ? "Đang cập nhật…" : pushEnabled ? "Tắt thông báo" : "Bật thông báo")}
              disabled={busy}
              onClick={() => void togglePush()}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {pushAction ? (
                  <>
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
                    <circle cx="20" cy="20" r="2" fill="currentColor" stroke="none" />
                  </>
                ) : pushEnabled ? (
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
                ) : (
                  <path d="M3 3l18 18M9 4a6 6 0 0 1 9 5c0 2 .3 3.4.8 4.5M6 9c0 6-3 6-3 8h14M10 21h4" />
                )}
              </svg>
            </button>
          </div>
        </div>
        <p className={notificationsStyles.pushStatus} role="status">
          {pushAction ? t("Đang cập nhật…") : pushState ? t(pushState) : pushOptIn && !pushEnabled ? t("Chưa kết nối") : ""}
        </p>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {!result && !error && <p>Đang tải thông báo…</p>}
        {result && (
          <>
            <ul className={notificationsStyles.list}>
              {visibleItems.map((item) => {
                const destination = destinationFor(item);
                const canOpen = Boolean(destination || !item.readAt);
                const Content = canOpen ? "button" : "div";
                return (
                  <li key={item.id} className={item.readAt ? "" : notificationsStyles.isUnread}>
                    <Content className={notificationsStyles.itemMain}
                      {...(canOpen ? { type: "button" as const, onClick: () => void open(item), disabled: working } : {})}>
                      <span className={notificationsStyles.dot} aria-hidden="true" />
                      <span className={notificationsStyles.itemContent}>
                        <span className={notificationsStyles.inboxLabels}>
                          <strong className={notificationsStyles.itemTitle}>{item.title}</strong>
                          {!item.readAt && <StatusPill tone="info">Chưa đọc</StatusPill>}
                        </span>
                        <span className={notificationsStyles.message}>{item.message}</span>
                        <time dateTime={item.createdAt}>
                          {new Date(item.createdAt).toLocaleString(locale)}
                        </time>
                      </span>
                      {(destination || !item.readAt) && <span className={notificationsStyles.itemAction}>
                        {destination ? actionLabel(destination) : "Đánh dấu đã đọc"} {destination && <span aria-hidden="true">→</span>}
                      </span>}
                    </Content>
                    <button className={notificationsStyles.deleteButton} type="button" disabled={working}
                      onClick={() => void deleteItem(item)} title={t("Xóa thông báo")}
                      aria-label={`${t("Xóa thông báo")}: ${item.title}`}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 6h16M9 6V4h6v2M6 9l1 11h10l1-11M10 10v7m4-7v7" />
                      </svg>
                    </button>
                  </li>
                );
              })}
            </ul>
            {!visibleItems.length && (
              <p data-ui="empty" className={notificationsStyles.empty}>
                {t(filter === "read" ? "Chưa có thông báo đã đọc."
                  : filter === "unread" ? "Bạn đã đọc hết thông báo." : "Chưa có thông báo.")}
              </p>
            )}
            {result.totalCount > result.pageSize && <nav className={notificationsStyles.pagination} aria-label="Phân trang thông báo">
              <button
                className="secondary"
                disabled={page <= 1}
                onClick={() => setPage((x) => x - 1)}
              >
                Trước
              </button>
              <span>
                Trang {page} / {Math.ceil(result.totalCount / result.pageSize)}
              </span>
              <button
                className="secondary"
                disabled={page * result.pageSize >= result.totalCount}
                onClick={() => setPage((x) => x + 1)}
              >
                Sau
              </button>
            </nav>}
          </>
        )}
      </section>
    </LocalizedTree>
  );
}
