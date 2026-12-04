"use client";

import Link from "next/link";
import Protected from "@/features/auth/components/Protected";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import styles from "../Account.module.css";
import view from "./VolunteerActivity.module.css";
import { ActivityList, ActivityPager, historyTime, useActivityList } from "../components/AccountActivity";
import AccountVolunteerTasks from "./AccountVolunteerTasks";
import { participationPath, registrationEndpoint, statuses, statusTone, useActivityCampaigns, type Registration } from "./VolunteerActivityData";

function Participation({ campaignFilter }: { campaignFilter?: string }) {
  const { t } = useLocale();
  const list = useActivityList<Registration>(campaignFilter
    ? `${registrationEndpoint}?${new URLSearchParams({ campaignId: campaignFilter })}` : registrationEndpoint);
  const campaigns = useActivityCampaigns(list.rows);
  const visibleRows = list.rows.filter((row) => row.status !== "WITHDRAWN");

  return <div className={styles.accountSubpage}>
    <header className={`${styles.accountPageHeading} ${styles.activityHero}`}>
      <h1>Hồ sơ tham gia</h1>
      <p>Theo dõi hồ sơ và xem lịch hoạt động của nhóm.</p>
    </header>
    <ActivityList title="Hồ sơ đã gửi">
      {campaignFilter && <p><Link href={participationPath}>Xem tất cả hồ sơ</Link></p>}
      {list.error && <p role="alert">{list.error} <button type="button" onClick={list.reload}>Tải lại</button></p>}
      {list.loading && <p role="status">Đang tải hồ sơ…</p>}
      {!list.loading && !list.error && !visibleRows.length && <p>
        {campaignFilter ? "Bạn chưa có hồ sơ có thể xem cho chiến dịch này." : "Bạn chưa có hồ sơ tình nguyện nào có thể xem."}{" "}
        <Link href={campaignFilter ? `/chien-dich/${encodeURIComponent(campaignFilter)}` : "/chien-dich"}>Xem chiến dịch</Link>
      </p>}
      {!list.loading && !list.error && visibleRows.map((row) => {
        const detail = `${participationPath}/${row.id}`;
        const confirmed = row.status === "APPROVED" && row.offers.some((offer) => offer.status === "CONFIRMED");
        return <div key={row.id}>
          <strong>{campaigns[row.campaignId] || "Chiến dịch tình nguyện"}</strong>
          <StatusPill tone={statusTone(row.status)}>{statuses[row.status] ?? row.status}</StatusPill>
          <span>Gửi lúc {historyTime(row.submittedAt)}</span>
          <div className={view.registrationActions}>
            {confirmed && <Link className={view.action} href={detail + "#my-schedule"}>{t("Xem lịch nhóm")}</Link>}
            <Link className={confirmed ? undefined : view.action} href={detail}>Xem hồ sơ</Link>
          </div>
        </div>;
      })}
      <ActivityPager page={list.page} next={list.rows.length === 20} disabled={list.loading} onChange={list.setPage} />
    </ActivityList>
    <AccountVolunteerTasks campaignFilter={campaignFilter} />
  </div>;
}

export default function AccountParticipationScreen({ campaignFilter }: { campaignFilter?: string }) {
  return <Protected><Participation key={campaignFilter || ""} campaignFilter={campaignFilter} /></Protected>;
}
