"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Protected from "@/features/auth/components/Protected";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { useNotifications } from "../components/NotificationProvider";
import type { InboxItem } from "../types";
import { inboxDestination } from "./inboxDestination";

export default function NotificationOpenScreen({ id }: { id: string }) {
  return <Protected><OpenNotification key={id} id={id} /></Protected>;
}

function OpenNotification({ id }: { id: string }) {
  const router = useRouter();
  const { t } = useLocale();
  const { refresh } = useNotifications();
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
      router.replace("/notifications");
      return;
    }
    const controller = new AbortController();
    api<InboxItem>(`/api/notifications/${id}/open`, { method: "PUT", signal: controller.signal })
      .then((item) => {
        if (controller.signal.aborted) return;
        router.replace(inboxDestination(item) ?? "/notifications");
        void refresh();
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [id, refresh, router]);

  if (error) return <section className="container">
    <p className="notice error" role="alert">{t("Không thể mở thông báo này.")}</p>
    <Link href="/notifications">{t("Về hộp thông báo")}</Link>
  </section>;
  return <p className="notice" role="status">{t("Đang mở thông báo…")}</p>;
}
