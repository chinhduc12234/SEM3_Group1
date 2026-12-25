"use client";

import { toast } from "@/shared/ui/feedback";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import styles from "../Campaigns.module.css";

export default function SaveCampaignButton({ campaignId }: { campaignId: string }) {
  const { user, loading, sessionUnavailable } = useAuth();
  const { t } = useLocale();
  if (loading || sessionUnavailable) return null;
  if (!user) return <Link className={`${styles.detailAction} ${styles.detailSaveAction}`} href={"/login?" + new URLSearchParams({ returnTo: `/chien-dich/${campaignId}` })}>
    {t("Đăng nhập để lưu chiến dịch")}
  </Link>;
  return <SaveControl key={`${user.id}:${campaignId}`} campaignId={campaignId} />;
}

function SaveControl({ campaignId }: { campaignId: string }) {
  const { t } = useLocale();
  const endpoint = `/api/campaigns/saved/${campaignId}`;
  const [saved, setSaved] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    api<{ saved: boolean }>(endpoint, { signal: controller.signal })
      .then((state) => { if (!controller.signal.aborted) setSaved(state.saved); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [endpoint, attempt]);

  async function toggle() {
    setBusy(true);
    setFailed(false);
    try {
      await api<void>(endpoint, { method: saved ? "DELETE" : "PUT" });
      setSaved(!saved);
      toast.success(saved ? "Đã bỏ lưu chiến dịch." : "Đã lưu chiến dịch");
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  return <div className={styles.detailSave}>
    {saved !== undefined && <button type="button" className={`${styles.detailAction} ${styles.detailSaveAction}`} aria-pressed={saved} disabled={busy} onClick={toggle}>
      {t(saved ? "Đã lưu chiến dịch" : "Lưu chiến dịch")}
    </button>}
    {saved && <><Link href="/account/saved">{t("Xem danh sách đã lưu")}</Link>
      <small>{t("Bạn sẽ nhận thông báo khi chương trình mở tuyển hoặc có suất tình nguyện trở lại.")}</small></>}
    {failed && <span role="alert">{t("Chưa cập nhật được trạng thái lưu.")}{" "}
      <button type="button" className="secondary" onClick={() => retry(attempt + 1)}>{t("Thử lại")}</button></span>}
  </div>;
}
