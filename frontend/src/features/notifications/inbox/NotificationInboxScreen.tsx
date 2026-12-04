"use client";
import notificationsStyles from "./NotificationInbox.module.css";
import { useEffect, useState } from "react";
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
            <button className="quiet" onClick={() => void refresh()}>
              Tải lại
            </button>
          </div>
          <details className={notificationsStyles.push}>
            <summary>
              <span>Thông báo trên trình duyệt</span>
              <StatusPill tone={pushEnabled ? "positive" : pushOptIn ? "warning" : "neutral"}>
                {t(pushEnabled ? "Đã bật trên trình duyệt" : pushOptIn ? "Chưa kết nối" : "Đang tắt trên trình duyệt")}
              </StatusPill>
            </summary>
            <p className="muted">Nhận thông báo hệ thống khi Give-AID chạy nền.</p>
            <p className="muted">Nếu Chrome đã cho phép nhưng Windows chưa hiện biểu ngữ, hãy kiểm tra quyền của Chrome trong Cài đặt → Hệ thống → Thông báo.</p>
            <div className={notificationsStyles.actions}>
              <button className={pushEnabled ? "secondary" : "primary"} disabled={busy}
                onClick={pushEnabled ? disablePush : enablePush}>
                {t(busy ? "Đang cập nhật…" : pushEnabled ? "Tắt thông báo" : "Bật thông báo")}
              </button>
              {pushOptIn && !pushEnabled && <button className="secondary" disabled={busy} onClick={disablePush}>{t("Tắt thông báo")}</button>}
            </div>
            {pushState && <p role="status">{pushState}</p>}
          </details>
        </div>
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
