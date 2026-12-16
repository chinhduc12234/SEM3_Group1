"use client";
import campaignStyles from "@/features/campaigns/Campaigns.module.css";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProgressTrack, Stat, StatGrid } from "@/shared/ui/StatusVisuals";
import { Campaign, campaignTypes } from "@/features/campaigns/types/campaigns";
import { useCampaignCauses } from "@/features/campaigns/hooks/useCampaignCauses";
import CampaignLocalizedTree from "@/features/campaigns/components/CampaignLocalizedTree";

type Expense = { name?: string; amount?: number | string; description?: string };
import {
  parseSubmissionDetails,
  sortSchedules,
  getCampaignRouteStops,
} from "@/features/campaigns/types/submission";
import { formatCampaignDate as date } from "../formatCampaignDate";
import CampaignSupport from "../components/CampaignSupport";
import CampaignItinerary from "../components/itinerary/CampaignItinerary";
import CampaignParticipationOptions from "../components/CampaignParticipationOptions";
import SaveCampaignButton from "../components/SaveCampaignButton";
import CampaignPublicProgress from "../components/CampaignPublicProgress";
export default function CampaignDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const { locale, t } = useLocale();
  const catalog = useCampaignCauses();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [error, setError] = useState("");
  const [progressRevision, setProgressRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api<Campaign>(`/api/campaigns/${id}`)
      .then((value) => {
        if (active) setCampaign(value);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const details = useMemo(
    () => parseSubmissionDetails(campaign?.additionalDetails) ?? {},
    [campaign?.additionalDetails],
  );
  const publicPlan = campaign?.publicPlan;
  useEffect(() => {
    if (!campaign || !/^(#activity-[0-9a-f-]{36}|#ket-qua|#tham-gia)$/.test(window.location.hash)) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [campaign]);
  const schedules = publicPlan ? publicPlan.days.map((day, index) => ({
    id: index + 1, date: day.date ?? "", title: day.title, description: day.description, location: day.location,
    activities: day.activities.map((activity, activityIndex) => ({
      id: activityIndex + 1, publicId: activity.id, cancelled: activity.cancelled,
      title: activity.title, start: activity.start?.slice(0, 5) ?? "",
      end: activity.end?.slice(0, 5) ?? "", ward: "", address: activity.location, detail: "",
    })),
  })) : sortSchedules(details.schedules ?? []);
  const stops = publicPlan ? publicPlan.days.flatMap((day, index) => {
    if (!day.mapPin && !day.ward && !day.location.trim()) return [];
    return [{ day: index + 1, activity: 0, title: day.title, date: date(day.date), start: "", detail: day.location,
      ward: day.ward ?? "", province: day.province ?? "", district: day.district ?? undefined, pin: day.mapPin,
      schedule: day.activities.map((activity) => [activity.start?.slice(0, 5), activity.title].filter(Boolean).join(" · ")) }];
  }) : getCampaignRouteStops(schedules);
  const cover = campaign?.media.find((media) => media.kind === "COVER");

  return (
    <CampaignLocalizedTree>
      <main className={`${campaignStyles.page} ${campaignStyles.detail}`}>
        <div className={campaignStyles.container}>
          <Link className={campaignStyles.back} href="/chien-dich">
            ← Tất cả chiến dịch
          </Link>
          {error ? (
            <p className={campaignStyles.state} role="alert">
              {error}
            </p>
          ) : !campaign ? (
            <p className={campaignStyles.state} role="status">
              Đang tải thông tin chiến dịch…
            </p>
          ) : (
            <>
              <header className={campaignStyles.detailHeading}>
                <div>
                  <p className={campaignStyles.eyebrow}>
                    <span /> {catalog.label(campaign.cause)} / {campaignTypes[campaign.campaignType]}
                  </p>
                  <h1 data-public-translation="">{campaign.title}</h1>
                  <p className={campaignStyles.detailDeck} data-public-translation="">{publicPlan?.summary || campaign.description}</p>
                  <div className={campaignStyles.detailMeta}>
                    <span>✳ &nbsp; GIVE-AID</span>
                    <span data-public-translation="">{campaign.location}</span>
                    <span>{campaign.lifecycle?.status === "POSTPONED" ? "Tạm hoãn" : campaign.lifecycle?.status === "CANCELLED"
                      ? "Đã hủy" : campaign.lifecycle?.status === "SUSPENDED" ? "Đang tạm dừng"
                      : campaign.lifecycle?.status === "TERMINATED" ? "Đã kết thúc sớm"
                      : campaign.publicOutcome ? "Đã kết thúc" : "Đã được tổ chức phê duyệt"}</span>
                  </div>
                  <Link href={`/organizations/public/${campaign.organizationId}`}>Xem tổ chức thực hiện</Link>
                  <SaveCampaignButton campaignId={campaign.id} />
                </div>
              </header>
              {cover && (
                <figure className={campaignStyles.detailCover}>
                  <img
                    src={`/api/campaigns/${id}/media/${cover.id}`}
                    alt={`Ảnh đại diện chiến dịch ${campaign.title}`}
                    data-public-translation=""
                  />
                  <figcaption>
                    {campaignTypes[campaign.campaignType]} <span>GIVE-AID</span>
                  </figcaption>
                </figure>
              )}
              <div className={campaignStyles.storyLayout}>
                <article className={campaignStyles.story} data-cp-story="">
                  {campaign.status === "PUBLISHED" && <>
                    <CampaignPublicProgress key={`progress-${campaign.id}`} campaign={campaign} revision={progressRevision} />
                    {!campaign.publicOutcome && (campaign.lifecycle?.status === "SUSPENDED" || campaign.lifecycle?.status === "TERMINATED") &&
                      <section id="tham-gia" className={campaignStyles.detailSection}>
                        <h2>{campaign.lifecycle.status === "SUSPENDED" ? "Chiến dịch đang tạm dừng" : "Chiến dịch đã kết thúc sớm"}</h2>
                        <p>{campaign.lifecycle.reason}</p>
                        <Link href="/account/payments">Ủng hộ của tôi</Link>
                      </section>}
                    {(campaign.lifecycle?.status === "POSTPONED" || campaign.lifecycle?.status === "CANCELLED") &&
                      <section id="tham-gia" className={campaignStyles.detailSection}>
                        <h2>{campaign.lifecycle.status === "POSTPONED" ? "Chiến dịch đang tạm hoãn" : "Chiến dịch đã hủy"}</h2>
                        <p data-public-translation="">{campaign.lifecycle.reason}</p>
                        {campaign.lifecycle.status === "POSTPONED" && campaign.lifecycle.proposedStartDate &&
                          <p>Ngày dự kiến {date(campaign.lifecycle.proposedStartDate)}</p>}
                        <p>{campaign.lifecycle.status === "POSTPONED" ? "Các đăng ký và lịch giao hiện vật đang tạm dừng."
                          : "Lịch giao hiện vật còn mở đã dừng. Bạn vẫn có thể xem lịch sử ủng hộ trong tài khoản."}</p>
                      </section>}
                    {!campaign.publicOutcome && campaign.lifecycle?.status === "ACTIVE" && campaign.lifecycle.scheduleMoved &&
                      <section className={campaignStyles.detailSection}>
                        <h2>Chiến dịch đã mở lại với lịch mới</h2>
                        <p data-public-translation="">{campaign.lifecycle.reason}</p>
                        <p>Kiểm tra lịch nhóm trong <Link href={`/account/participation?campaignId=${campaign.id}`}>Hồ sơ tham gia</Link> hoặc
                          giờ giao mới trong <Link href="/account/payments">Ủng hộ của tôi</Link>.</p>
                      </section>}
                    {!campaign.publicOutcome && (!campaign.lifecycle || campaign.lifecycle.status === "ACTIVE") &&
                      <div id="tham-gia"><CampaignParticipationOptions key={campaign.id} campaign={campaign}
                      onProgressChanged={() => setProgressRevision((value) => value + 1)} /></div>}
                  </>}
                  {campaign.publicOutcome && <section className={`${campaignStyles.detailSection} ${campaignStyles.outcome}`} id="ket-qua" aria-labelledby="outcome-title">
                    <h2 id="outcome-title">{t("Kết quả chương trình")}</h2>
                    <p className={campaignStyles.detailDeck} data-public-translation="">{campaign.publicOutcome.summary}</p>
                    <StatGrid label={t("Kết quả thực hiện")}>
                      <Stat label={t("Hoạt động hoàn thành")} tone="positive" value={campaign.publicOutcome.completedActivities} />
                      <Stat label={t("Hoạt động đã hủy")} value={campaign.publicOutcome.cancelledActivities} />
                      <Stat label={t("Lượt tình nguyện viên có mặt")} value={campaign.publicOutcome.volunteerAttendances} />
                      <Stat label={t("Tổng chi thực tế")} value={new Intl.NumberFormat(locale, {
                        style: "currency", currency: "VND",
                      }).format(campaign.publicOutcome.actualExpenses)} />
                    </StatGrid>
                    {campaign.publicOutcome.completedActivities + campaign.publicOutcome.cancelledActivities > 0 &&
                      <ProgressTrack limit={campaign.publicOutcome.completedActivities + campaign.publicOutcome.cancelledActivities}
                        segments={[{ value: campaign.publicOutcome.completedActivities, tone: "positive" },
                          { value: campaign.publicOutcome.cancelledActivities, tone: "neutral" }]}
                        label={`${t("Hoạt động hoàn thành")} ${campaign.publicOutcome.completedActivities} · ${t("Hoạt động đã hủy")} ${campaign.publicOutcome.cancelledActivities}`} />}
                  </section>}
                  <section className={campaignStyles.detailSection}>
                    <h2>Thông tin chương trình</h2>
                    <div className={campaignStyles.storyBody} data-public-translation="">
                      {campaign.description
                        .split(/\n+/)
                        .filter(Boolean)
                        .map((paragraph, index) => (
                          <p key={index}>{paragraph}</p>
                        ))}
                    </div>
                    {publicPlan?.goal && <p><strong>Mục tiêu chương trình</strong> · <span data-public-translation="">{publicPlan.goal}</span></p>}
                    {publicPlan?.outcomes && <p><strong>Kết quả dự kiến</strong> · <span data-public-translation="">{publicPlan.outcomes}</span></p>}
                    <dl className={campaignStyles.publicGrid}>
                      <div>
                        <dt>Đối tượng thụ hưởng</dt>
                        <dd data-public-translation="">{campaign.beneficiaryDescription || catalog.label(campaign.cause) || "—"}</dd>
                      </div>
                      <div>
                        <dt>Thời gian chiến dịch</dt>
                        <dd>
                          {date(campaign.startDate)} – {date(campaign.endDate)}
                        </dd>
                      </div>
                      <div>
                        <dt>Địa điểm</dt>
                        <dd data-public-translation="">{details.province || campaign.location || (publicPlan?.eventFormat === "ONLINE" ? "Trực tuyến" : "—")}</dd>
                      </div>
                      <div>
                        <dt>Email liên hệ</dt>
                        <dd>{campaign.contactEmail || "Không cung cấp"}</dd>
                      </div>
                      <div>
                        <dt>Điện thoại liên hệ</dt>
                        <dd>{campaign.contactPhone}</dd>
                      </div>
                    </dl>
                  </section>

                  {publicPlan ? <>
                    {publicPlan.fundraisingPurpose && <section className={campaignStyles.detailSection}>
                      <h2>Kế hoạch gây quỹ</h2>
                      <p data-public-translation="">{publicPlan.fundraisingPurpose}</p>
                    </section>}
                    {campaign.media.some((media) => media.kind === "GALLERY") && <section className={campaignStyles.detailSection}>
                      <h2>Hình ảnh chương trình</h2>
                      <div className={campaignStyles.galleryGrid}>
                        {campaign.media.filter((media) => media.kind === "GALLERY").map((media, index) => <figure key={media.id}>
                          <img src={`/api/campaigns/${id}/media/${media.id}`} loading="lazy" alt={`Hình ảnh ${index + 1} của ${campaign.title}`} data-public-translation="" />
                        </figure>)}
                      </div>
                    </section>}
                  </> : (!campaign.lifecycle || campaign.lifecycle.status === "ACTIVE") && <CampaignSupport
                    campaign={campaign}
                    details={details}
                    onDownloadError={setError}
                  />}
                  <CampaignItinerary
                    schedules={schedules}
                    stops={stops}
                    province={publicPlan ? "" : details.province || campaign.location}
                  />
                </article>

                <aside className={campaignStyles.facts}>
                  <div className={campaignStyles.factsInner}>
                    <h2>Thông tin chiến dịch</h2>
                    <dl>
                      <div>
                        <dt>Thời gian</dt>
                        <dd>{campaign.startDate === campaign.endDate ? date(campaign.startDate) : `${date(campaign.startDate)} – ${date(campaign.endDate)}`}</dd>
                      </div>
                      <div>
                        <dt>Địa điểm</dt>
                        <dd data-public-translation="">{details.province || campaign.location || (publicPlan?.eventFormat === "ONLINE" ? "Trực tuyến" : "—")}</dd>
                      </div>
                      <div>
                        <dt>Mục tiêu quyên góp</dt>
                        <dd>
                          {campaign.goalAmount.toLocaleString("vi-VN")} <small>VNĐ</small>
                        </dd>
                      </div>
                      {!publicPlan && <div>
                        <dt>Số tình nguyện viên dự kiến</dt>
                        <dd>
                          {campaign.volunteerTarget} <small>người</small>
                        </dd>
                      </div>}
                      <div>
                        <dt>Số lịch biểu</dt>
                        <dd>
                          {schedules.length} <small translate="no">{locale === "vi" ? "ngày" : schedules.length === 1 ? "day" : "days"}</small>
                        </dd>
                      </div>
                      <div>
                        <dt>Số điểm trên lịch trình</dt>
                        <dd>{stops.length}</dd>
                      </div>
                    </dl>
                    <div className={campaignStyles.contact}>
                      <span>LIÊN HỆ CHIẾN DỊCH</span>
                      <p>
                        {campaign.contactEmail || "Không cung cấp email"}
                        <br />
                        {campaign.contactPhone}
                      </p>
                    </div>
                    <Link className={campaignStyles.backList} href="/chien-dich">
                      Khám phá chiến dịch khác <span>↗</span>
                    </Link>
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </main>
    </CampaignLocalizedTree>
  );
}
