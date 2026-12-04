"use client";
import notificationsStyles from "./NotificationInbox.module.css";
import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Protected from "@/features/auth/components/Protected";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import { useNotifications } from "@/features/notifications/components/NotificationProvider";
import type { InboxItem, InboxPage } from "@/features/notifications/types";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";

import { inboxDestination } from "./inboxDestination";

function actionLabel(destination: string) {
  if (destination.startsWith("/account/participation/")) return "Xem lịch nhóm";
  if (destination.includes("/manage/budget/")) return "Xem ngân sách";
  if (destination.endsWith("/team-execution") || destination.endsWith("/execution")) return "Xem lịch và tiến độ";
  if (destination.endsWith("/execution/summary")) return "Xem tổng kết";
  if (destination.endsWith("/field-work")) return "Xem việc được giao";
  return "Xem chi tiết";
}

export default function NotificationInboxScreen() {
  return (
    <Protected>
      <Inbox />
    </Protected>
  );
}
function Inbox() {
  const { user } = useAuth();
  const { t, locale } = useLocale();
  const router = useRouter();
  const { revision, connected, pushEnabled, pushOptIn, pushState, busy, enablePush, disablePush, refresh } =
    useNotifications();
  const [page, setPage] = useState(1);
  const [unread, setUnread] = useState(false);
  const [result, setResult] = useState<InboxPage | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pushAction, setPushAction] = useState<"enable" | "disable" | null>(null);
  useEffect(() => {
    let active = true;
    api<InboxPage>(`/api/notifications?page=${page}&unread=${unread}`)
      .then((data) => {
        if (active) {
          const lastPage = Math.max(1, Math.ceil(data.totalCount / data.pageSize));
          if (page > lastPage) {
            setPage(lastPage);
            return;
          }
          setResult(data);
          setError("");
        }
      })
      .catch((ex) => {
        if (active) setError(ex.message);
      });
    return () => {
      active = false;
    };
  }, [page, unread, revision, user?.id]);
  async function open(item: InboxItem) {
    setWorking(true);
    setError("");
    try {
      await api(`/api/notifications/${item.id}/read`, { method: "PUT" });
      const destination = inboxDestination(item);
      if (destination) router.push(destination);
      void refresh();
    } catch (ex) {
      setError((ex as Error).message);
    } finally {
      setWorking(false);
    }
  }
  async function readAll() {
    if (!result) return;
    setWorking(true);
    try {
      await api("/api/notifications/read-all", {
        method: "PUT",
        body: JSON.stringify({ through: result.asOf }),
      });
      toast.success(t("Đã đánh dấu tất cả đã đọc."));
      await refresh();
    } catch (ex) {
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
  return (
    <LocalizedTree>
      <section className={notificationsStyles.inbox}>
        <div className={notificationsStyles.inboxHero}>
          <div>
            <h1>Thông báo</h1>
            <div className={notificationsStyles.inboxLabels}>
              {result && <StatusPill tone={result.unreadCount ? "info" : "neutral"}>{result.unreadCount} chưa đọc</StatusPill>}
              {result && !connected && <span className={notificationsStyles.connectionStatus}>Đang kết nối lại. Bạn vẫn có thể tải lại danh sách.</span>}
            </div>
          </div>
          <button
            className="secondary"
            onClick={readAll}
            disabled={working || !result?.unreadCount}
          >
            Đánh dấu tất cả đã đọc
          </button>
        </div>
        <div className={notificationsStyles.toolbar}>
          <div className={notificationsStyles.actions} role="group" aria-label="Lọc thông báo">
            <button
              className={!unread ? "" : "secondary"}
              aria-pressed={!unread}
              onClick={() => {
                setUnread(false);
                setPage(1);
              }}
            >
              Tất cả
            </button>
            <button
              className={unread ? "" : "secondary"}
              aria-pressed={unread}
              onClick={() => {
                setUnread(true);
                setPage(1);
              }}
            >
              Chưa đọc
            </button>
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
              {result.items.map((item) => {
                const destination = inboxDestination(item);
                return (
                  <li key={item.id} className={item.readAt ? "" : notificationsStyles.isUnread}>
                    <button onClick={() => open(item)} disabled={working}>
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
                    </button>
                  </li>
                );
              })}
            </ul>
            {!result.items.length && (
              <p className={notificationsStyles.empty}>
                {unread
                  ? "Bạn đã đọc hết thông báo."
                  : "Chưa có thông báo."}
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
