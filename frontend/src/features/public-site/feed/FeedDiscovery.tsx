"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CampaignListItem } from "@/features/campaigns/types/campaigns";
import { api } from "@/shared/api/api";
import type { PageResult } from "@/shared/api/pagination";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import styles from "./CommunityFeed.module.css";

export default function FeedDiscovery() {
  const { t, locale } = useLocale();
  const [campaigns, setCampaigns] = useState<CampaignListItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<PageResult<CampaignListItem>>("/api/campaigns?page=1", { signal: controller.signal })
      .then(({ items }) => setCampaigns(items.slice(0, 4)))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  const currency = new Intl.NumberFormat(locale === "vi" ? "vi-VN" : "en", {
    style: "currency", currency: "VND", maximumFractionDigits: 0,
  });

  return (
    <aside className={styles.discovery} aria-label={t("Khám phá")}>
      <section className={styles.discoveryCard}>
        <h2>{t("Khám phá chiến dịch")}</h2>
        {failed ? <p>{t("Chưa tải được danh sách chiến dịch.")}</p> :
          campaigns === null ? <p role="status">{t("Đang tải…")}</p> :
          campaigns.length === 0 ? <p>{t("Chưa có chiến dịch công khai.")}</p> :
          <ul>
            {campaigns.map((campaign) => <li key={campaign.id}>
              <Link href={`/chien-dich/${campaign.id}`} className={styles.campaignLink}>
                {campaign.coverMediaId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className={styles.campaignImage} src={`/api/campaigns/${campaign.id}/media/${campaign.coverMediaId}`} alt="" loading="lazy" />
                ) : <span className={styles.campaignImage} aria-hidden="true">✦</span>}
                <span className={styles.campaignMeta}>
                  <strong>{campaign.title}</strong>
                  {campaign.goalAmount > 0 && <small>{t("Mục tiêu")} · {currency.format(campaign.goalAmount)}</small>}
                </span>
              </Link>
            </li>)}
          </ul>}
        <Link className={styles.discoveryLink} href="/chien-dich">{t("Xem tất cả chiến dịch")} <span aria-hidden="true">↗</span></Link>
      </section>

      <section className={`${styles.discoveryCard} ${styles.joinCard}`}>
        <div className={styles.joinImage} />
        <div className={styles.joinCopy}>
          <h2>{t("Tham gia cùng Give-AID")}</h2>
          <p>{t("Tìm hiểu cách ủng hộ, góp hiện vật hoặc tham gia tình nguyện.")}</p>
          <Link className={styles.discoveryLink} href="/cach-tham-gia">{t("Cách tham gia")} <span aria-hidden="true">↗</span></Link>
        </div>
      </section>
    </aside>
  );
}
