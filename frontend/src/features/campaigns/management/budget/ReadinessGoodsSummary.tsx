"use client";

import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import type { DonationSummary } from "../../components/donation/donationTypes";
import InKindInventoryPanel from "./InKindInventoryPanel";

export default function ReadinessGoodsSummary({ campaignId }: { campaignId: string }) {
  const { t, locale } = useLocale();
  const [targets, setTargets] = useState<DonationSummary["inKindTargets"]>();
  const [error, setError] = useState("");
  const number = new Intl.NumberFormat(locale);

  useEffect(() => {
    const controller = new AbortController();
    const endpoint = `/api/donations/campaigns/${campaignId}/summary`;
    api<DonationSummary>(endpoint, { signal: controller.signal }).then((summary) => {
      if (!controller.signal.aborted) setTargets(summary.inKindTargets);
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [campaignId]);

  return <div>
    {error ? <p role="alert">{t(error)}</p> : !targets && <p role="status">{t("Đang tải đối chiếu hiện vật…")}</p>}
    {!!targets?.length && <ul>{targets.map((item) => <li key={item.budgetItemId}>
      <strong>{item.name}</strong>
      <p>{t("Đã nhận")} {number.format(item.receivedQuantity)} / {number.format(item.targetQuantity)} {item.unit}
        {" · "}{t("Chờ giao")} {number.format(item.reservedQuantity)} {item.unit}</p>
    </li>)}</ul>}
    <InKindInventoryPanel campaignId={campaignId} readOnly />
  </div>;
}
