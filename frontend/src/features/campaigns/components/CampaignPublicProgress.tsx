"use client";

import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProgressTrack, Stat, StatGrid } from "@/shared/ui/StatusVisuals";
import type { Campaign } from "../types/campaigns";
import type { DonationSummary } from "./donation/donationTypes";
import styles from "./CampaignPublicProgress.module.css";

type VolunteerTotals = { submittedCount: number; confirmedVolunteerCount: number };

export default function CampaignPublicProgress({ campaign, revision }: { campaign: Campaign; revision: number }) {
  const { t, locale } = useLocale();
  const [money, setMoney] = useState<DonationSummary>();
  const [volunteers, setVolunteers] = useState<VolunteerTotals>();
  const [failed, setFailed] = useState({ money: false, volunteers: false });
  const { id, goalAmount, volunteerTarget } = campaign;

  useEffect(() => {
    const controller = new AbortController();
    if (goalAmount > 0) api<DonationSummary>(`/api/donations/campaigns/${id}/summary`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setMoney(result); })
      .catch(() => { if (!controller.signal.aborted) setFailed((current) => ({ ...current, money: true })); });
    if (volunteerTarget > 0) api<VolunteerTotals>(`/api/volunteers/campaigns/${id}/availability`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setVolunteers(result); })
      .catch(() => { if (!controller.signal.aborted) setFailed((current) => ({ ...current, volunteers: true })); });
    return () => controller.abort();
  }, [id, goalAmount, volunteerTarget, revision]);

  if (goalAmount <= 0 && volunteerTarget <= 0) return null;
  const cash = new Intl.NumberFormat(locale, { style: "currency", currency: "VND" });
  const count = new Intl.NumberFormat(locale);
  return <section aria-label={t("Tiến độ tham gia")}>
    <StatGrid label={t("Tiến độ tham gia")} className={styles.stats}>
      {goalAmount > 0 && <Stat label={t("Tiền ủng hộ đã xác nhận")}
        value={money ? cash.format(money.donatedAmount) : "—"}
        detail={<>
          {t("Mục tiêu quyên góp")} {cash.format(money?.targetAmount || goalAmount)}
          {money && <>
          <ProgressTrack limit={money.targetAmount || goalAmount} segments={[{ value: money.donatedAmount, tone: "positive" }]}
            label={t("Tiến độ gây quỹ")} />
          {!!money.simulatedAmount && <span>{t("Trong đó, ghi nhận qua luồng nội bộ")} {cash.format(money.simulatedAmount)}</span>}
          </>}
          {!money && failed.money && <span>{t("Chưa tải được tiến độ ủng hộ")}</span>}
        </>} />}
      {volunteerTarget > 0 && <Stat label={t("Người đăng ký tình nguyện")}
        value={volunteers ? count.format(volunteers.submittedCount) : "—"}
        detail={<>
          {t("Số tình nguyện viên cần")} {count.format(volunteerTarget)}
          {volunteers && <><br />{t("Đã xác nhận")} <strong>{count.format(volunteers.confirmedVolunteerCount)}</strong></>}
          {!volunteers && failed.volunteers && <span>{t("Chưa tải được số liệu tình nguyện")}</span>}
        </>} />}
    </StatGrid>
  </section>;
}
