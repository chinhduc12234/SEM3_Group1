"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Protected from "@/features/auth/components/Protected";
import { api, ApiError } from "@/shared/api/api";
import { ProcessSteps, StatusPill } from "@/shared/ui/StatusVisuals";
import { formatCampaignDate } from "@/features/campaigns/formatCampaignDate";
import styles from "../Account.module.css";
import view from "./VolunteerActivity.module.css";
import { ActivityList, historyTime } from "../components/AccountActivity";
import { participationPath, registrationEndpoint, statuses, statusTone, type Registration } from "./VolunteerActivityData";
import VolunteerSchedule from "./VolunteerSchedule";
import type { VolunteerScheduleOpenings } from "./volunteerScheduleData";

const stages = ["Gửi hồ sơ", "Xếp nhóm"];
const openStatuses = ["SUBMITTED", "UNDER_REVIEW", "WAITLISTED", "APPROVED"];

function Details({ fields }: { fields: readonly (readonly [string, string | null, boolean?])[] }) {
  const present = fields.filter(([, value]) => value?.trim());
  return present.length > 0 && <dl className={view.fields}>
    {present.map(([label, value, preserve]) => (
      <div key={label}><dt>{label}</dt><dd translate={preserve ? "no" : undefined}>{value}</dd></div>
    ))}
  </dl>;
}

function RegistrationDetail({ registrationId }: { registrationId: string }) {
  const router = useRouter();
  const [registration, setRegistration] = useState<Registration>();
  const [openings, setOpenings] = useState<VolunteerScheduleOpenings>();
  const [scheduleError, setScheduleError] = useState(false);
  const [scheduleRevision, setScheduleRevision] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [revision, setRevision] = useState(0);
  const endpoint = `${registrationEndpoint}/${encodeURIComponent(registrationId)}`;
  const campaignId = registration?.campaignId;
  const profile = registration?.profile;

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    api<Registration>(endpoint, { signal }).then((row) => {
      if (signal.aborted) return;
      if (row.status === "WITHDRAWN") setUnavailable(true);
      else setRegistration(row);
    }).catch((failure: unknown) => {
      if (signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 404) setUnavailable(true);
      else setLoadError((failure as Error).message);
    });
    return () => controller.abort();
  }, [endpoint, revision]);

  const [campaignTitle, setCampaignTitle] = useState("");
  useEffect(() => {
    if (!campaignId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    api<VolunteerScheduleOpenings>(`/api/campaigns/${encodeURIComponent(campaignId)}/volunteer-openings`, { signal })
      .then((result) => {
        if (!signal.aborted) {
          setOpenings(result);
          setScheduleError(false);
        }
      })
      .catch(() => {
        if (signal.aborted) return;
        setScheduleError(true);
        void api<{ title: string }>(`/api/campaigns/${encodeURIComponent(campaignId)}`, { signal })
          .then(({ title }) => { if (!signal.aborted) setCampaignTitle(title); })
          .catch(() => undefined);
      });
    return () => controller.abort();
  }, [campaignId, scheduleRevision]);

  const activeOffers = registration?.offers.filter((offer) => offer.status === "OFFERED" || offer.status === "CONFIRMED") ?? [];
  const assigned = registration?.status === "APPROVED" && activeOffers.length > 0;
  const note = registration?.note === "Hồ sơ được duyệt tự động. Bạn có thể xác nhận ca bên dưới."
    ? "Hồ sơ được duyệt tự động và đã được xếp vào nhóm." : registration?.note;
  const optionalFields = profile ? [
    ["Ngày sinh", profile.dateOfBirth ? formatCampaignDate(profile.dateOfBirth) : null],
    ["Nghề nghiệp", profile.occupation], ["Kỹ năng", profile.skills], ["Kinh nghiệm", profile.experience],
    ["Lý do tham gia", profile.motivation], ["Người liên hệ khẩn cấp", profile.emergencyContactName, true],
    ["Số điện thoại liên hệ khẩn cấp", profile.emergencyContactPhone],
  ] as const : [];

  return <div className={styles.accountSubpage}>
    <Link className={view.back} href={participationPath}>← Hồ sơ tham gia</Link>
    <header className={`${styles.accountPageHeading} ${styles.activityHero} ${view.detailHeader}`}>
      <h1>Chi tiết hồ sơ tình nguyện</h1>
      {registration && <div className={view.headerMeta}>
        <strong data-public-translation={openings?.campaignTitle || campaignTitle ? "" : undefined}>{openings?.campaignTitle || campaignTitle || "Chiến dịch tình nguyện"}</strong>
        <StatusPill tone={statusTone(registration.status)}>{statuses[registration.status] ?? registration.status}</StatusPill>
        <span>Gửi lúc {historyTime(registration.submittedAt)}</span>
        <Link href={`/chien-dich/${registration.campaignId}`}>Mở trang chiến dịch</Link>
      </div>}
    </header>
    {unavailable && <ActivityList title="Hồ sơ không còn khả dụng">
      <p>Hãy quay lại danh sách để xem những hồ sơ hiện có của bạn.</p>
      <p><Link href={participationPath}>Về Hồ sơ tham gia</Link></p>
    </ActivityList>}
    {loadError && <ActivityList title="Chưa tải được hồ sơ">
      <p role="alert">{loadError}</p>
      <button type="button" onClick={() => { setLoadError(""); setRevision((value) => value + 1); }}>Tải lại</button>
    </ActivityList>}
    {!registration && !unavailable && !loadError && <p role="status">Đang tải chi tiết hồ sơ…</p>}

    {registration && <>
      <VolunteerSchedule status={registration.status} offers={registration.offers} openings={openings} error={scheduleError}
        onRetry={() => { setScheduleError(false); setScheduleRevision((value) => value + 1); }} />
      {openStatuses.includes(registration.status) && <ActivityList title="Tiến độ hồ sơ">
        <ProcessSteps labels={stages} current={1} finished={assigned} />
        {note && <p>{note}</p>}
      </ActivityList>}
      {!openStatuses.includes(registration.status) && registration.note &&
        <ActivityList title="Phản hồi của ban tổ chức"><p>{registration.note}</p></ActivityList>}
      {profile && (
        <div className={view.detailGrid}>
          <ActivityList title="Thông tin liên hệ">
            <Details fields={[["Họ và tên", profile.fullName, true], ["Email", profile.email], ["Số điện thoại", profile.phoneNumber]]} />
          </ActivityList>
          <ActivityList title="Lịch trình hoạt động">
            <p><Link href={`/chien-dich/${registration.campaignId}`}>Mở trang chiến dịch</Link></p>
          </ActivityList>
        </div>
      )}
      {optionalFields.some(([, value]) => value?.trim()) &&
        <ActivityList title="Thông tin bổ sung"><Details fields={optionalFields} /></ActivityList>}
      <ActivityList title="Lịch hoạt động của nhóm">
        {!registration.offers.length && <p>Hồ sơ chưa được xếp vào nhóm.</p>}
        {registration.offers.map((offer) => {
          const group = openings?.groups.find((item) => item.id === offer.groupId);
          const schedule = (openings?.days ?? []).filter((day) => group?.activityIds
            ? day.activities.some((activity) => group.activityIds?.includes(activity.id))
            : day.id === group?.dayId);
          const active = offer.status === "OFFERED" || offer.status === "CONFIRMED";
          return <div key={offer.id}><strong>{group?.name || "Ca tình nguyện"}</strong>
            {group?.teamName && <span>{group.teamName}</span>}
            {group?.teamLeaderName && <span>Phụ trách: <span translate="no">{group.teamLeaderName}</span></span>}
            <StatusPill tone={active ? "positive" : "neutral"}>{active ? "Đã xếp vào nhóm" : "Ca đã kết thúc"}</StatusPill>
            {schedule.length > 0 && <ul>
              {schedule.map((day) => {
                const activities = day.activities.filter((activity) => group?.activityIds
                  ? group.activityIds.includes(activity.id) : !group?.activityId || group.activityId === activity.id);
                return <li key={day.id}>
                  <strong>{day.date ? formatCampaignDate(day.date) : day.title}</strong>
                  {activities.length === 0 && <span>{day.title} · {day.location || openings?.location}</span>}
                  {activities.length > 0 && <ul>
                    {[...activities].sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "")).map((activity) =>
                      <li key={activity.id}>
                        <strong data-public-translation="">{activity.title}</strong>
                        <span>{[[activity.start?.slice(0, 5), activity.end?.slice(0, 5)].filter(Boolean).join(" – "),
                          activity.location || day.location || openings?.location].filter(Boolean).join(" · ")}</span>
                        {activity.description && <span data-public-translation="">{activity.description}</span>}
                      </li>)}
                  </ul>}
                </li>;
              })}
            </ul>}
          </div>;
        })}
      </ActivityList>
      {openStatuses.includes(registration.status) &&
        <div className={view.footer}><button className="secondary" type="button" onClick={() => router.push(participationPath)}>Quay lại hồ sơ tham gia</button></div>}
    </>}
  </div>;
}

export default function AccountRegistrationDetailScreen({ registrationId }: { registrationId: string }) {
  return <Protected><RegistrationDetail registrationId={registrationId} /></Protected>;
}
