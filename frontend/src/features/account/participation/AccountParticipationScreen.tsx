"use client";

import Link from "next/link";
import Protected from "@/features/auth/components/Protected";
import { StatusPill } from "@/shared/ui/StatusVisuals";
import styles from "../Account.module.css";
import view from "./VolunteerActivity.module.css";
import { ActivityList, ActivityPager, historyTime, useActivityList } from "../components/AccountActivity";
import AccountVolunteerTasks from "./AccountVolunteerTasks";
import { participationPath, registrationEndpoint, statuses, useParticipationCampaigns, type Registration } from "./VolunteerActivityData";
import { participationFilters, participationNextStep, type ParticipationFilter } from "./participationTracking";

type Filters = { campaignFilter?: string; stage?: ParticipationFilter };

function Participation({ campaignFilter, stage }: Filters) {
  const query = new URLSearchParams();
  if (campaignFilter) query.set("campaignId", campaignFilter);
  if (stage) query.set("stage", stage);
  const list = useActivityList<Registration>(`${registrationEndpoint}${query.size ? "?" + query : ""}`);
  const { campaigns, error: campaignsError, reload: reloadCampaigns } = useParticipationCampaigns(list.rows);

  function filterPath(filter?: ParticipationFilter) {
    const next = new URLSearchParams(query);
    if (filter) next.set("stage", filter);
    else next.delete("stage");
    return next.size ? `${participationPath}?${next}` : participationPath;
  }

  return <div className={styles.accountSubpage}>
    <header className={`${styles.accountPageHeading} ${styles.activityHero}`}>
      <h1>Hồ sơ tham gia</h1>
      <p>Theo dõi hồ sơ và xem lịch hoạt động của nhóm.</p>
    </header>
    <ActivityList title="Hồ sơ đã gửi">
      {campaignFilter && <p><Link href={participationPath}>Xem hồ sơ của mọi chiến dịch</Link></p>}
      <nav aria-label="Lọc theo trạng thái hồ sơ" className={view.registrationFilters}>
        <Link href={filterPath()} aria-current={stage ? undefined : "page"}>Tất cả</Link>
        {(Object.entries(participationFilters) as [ParticipationFilter, string][]).map(([filter, label]) =>
          <Link key={filter} href={filterPath(filter)} aria-current={stage === filter ? "page" : undefined}>{label}</Link>)}
      </nav>
      {list.error && <p role="alert">{list.error} <button type="button" onClick={list.reload}>Tải lại</button></p>}
      {list.loading && <p role="status">Đang tải hồ sơ…</p>}
      {!list.loading && !list.error && campaignsError && <p role="status">
        Chưa tải được cập nhật chiến dịch. <button type="button" onClick={reloadCampaigns}>Thử lại</button>
      </p>}
      {!list.loading && !list.error && !list.rows.length && <p>
        {stage ? "Không có hồ sơ theo bộ lọc này." : list.page > 1 ? "Đã xem hết hồ sơ."
          : campaignFilter ? "Bạn chưa có hồ sơ cho chiến dịch này." : "Bạn chưa có hồ sơ tình nguyện."}{" "}
        {!stage && list.page === 1 && <Link href={campaignFilter ? `/chien-dich/${encodeURIComponent(campaignFilter)}` : "/chien-dich"}>Xem chiến dịch</Link>}
      </p>}
      {!list.loading && !list.error && list.rows.map((row) => {
        const detail = `${participationPath}/${row.id}`;
        const campaign = campaigns[row.campaignId];
        const step = participationNextStep(row, campaign?.status);
        const confirmed = step.key === "CONFIRMED";
        return <div key={row.id}>
          <strong data-public-translation={campaign ? "" : undefined}>{campaign?.title || "Chiến dịch tình nguyện"}</strong>
          <StatusPill tone={step.tone}>{step.label}</StatusPill>
          <span>{statuses[row.status] ?? row.status} · Gửi lúc {historyTime(row.submittedAt)}</span>
          <p className={view.registrationGuidance}>{step.description}</p>
          <div className={view.registrationActions}>
            {confirmed && <Link className={view.action} href={detail + "#my-schedule"}>Xem lịch nhóm</Link>}
            <Link className={confirmed ? undefined : view.action} href={detail}>Xem hồ sơ</Link>
          </div>
        </div>;
      })}
      <ActivityPager page={list.page} next={list.rows.length === 20} disabled={list.loading} onChange={list.setPage} />
    </ActivityList>
    <AccountVolunteerTasks campaignFilter={campaignFilter} />
  </div>;
}

export default function AccountParticipationScreen({ campaignFilter, stage }: Filters) {
  return <Protected><Participation key={`${campaignFilter ?? ""}:${stage ?? ""}`} campaignFilter={campaignFilter} stage={stage} /></Protected>;
}
