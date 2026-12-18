"use client";

import { confirmAction, toast } from "@/shared/ui/feedback";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import styles from "@/features/account/Account.module.css";
import InKindAppointmentCode from "@/features/campaigns/components/donation/InKindAppointmentCode";
import { appointmentTime, defaultReceivingTimezone, displayReceivingTime, type InKindAppointment, type InKindPoint } from "@/features/campaigns/components/donation/inKind";
import Protected from "@/features/auth/components/Protected";
import { api, ApiError } from "@/shared/api/api";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { ProcessSteps, ProgressTrack, StatusPill } from "@/shared/ui/StatusVisuals";
import { ActivityList, ActivityPager, historyTime, useActivityList } from "../components/AccountActivity";
import type { CampaignLifecycle } from "@/features/campaigns/types/campaigns";
import { useParticipationCampaigns } from "../participation/VolunteerActivityData";
import type { ParticipationCampaignStatus } from "../participation/participationTracking";
import { paymentRowState } from "./paymentRowState";

type Payment = { id: string; campaignId: string; campaignTitle: string; targetName: string; amount: number;
  status: string; reference: string; expiresAt: string; confirmedAt: string | null };
type Pledge = InKindAppointment;

const statuses: Record<string, string> = {
  PENDING: "Đang chờ", OTP_PENDING: "Chờ OTP", CONFIRMED: "Chưa đối soát thanh toán", EXPIRED: "Hết hạn",
  RESCHEDULE_REQUIRED: "Cần chọn lịch mới", APPROVED: "Đang hẹn giao", RECEIVED: "Đã nhận đủ", REJECTED: "Đã từ chối", CANCELLED: "Đã hủy",
};
const duration = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const pledgePath = "/api/donations/in-kind/me";
const pledgeSteps = ["Đặt lịch", "Giao tại điểm nhận", "Nhận đủ hiện vật"];
const pledgeTone = (status: string) => status === "RECEIVED" ? "positive" : status === "APPROVED" ? "info" : status === "PENDING" ? "warning" : "neutral";

const paymentRestrictions: Partial<Record<ParticipationCampaignStatus, string>> = {
  POSTPONED: "Chiến dịch đang tạm hoãn. Giao dịch tạm dừng.",
  CANCELLED: "Chiến dịch đã hủy. Giao dịch đã dừng.",
  CLOSED: "Chiến dịch đã kết thúc.",
};

function PaymentRow({ row, campaignStatus }: { row: Payment; campaignStatus?: ParticipationCampaignStatus }) {
  const { t } = useLocale();
  const { pending, status, canContinue } = paymentRowState(row.status, row.expiresAt, campaignStatus);
  return <div id={"payment-" + row.id}>
    <strong><span data-public-translation="">{row.campaignTitle}</span> · {duration.format(row.amount)}</strong>
    <StatusPill tone={status === "CONFIRMED" ? "neutral" : pending ? "warning" : "neutral"}>{t(statuses[status] ?? status)}</StatusPill>
    <span>{row.targetName}</span>
    <span>Mã tham chiếu {row.reference}{row.confirmedAt && " · " + historyTime(row.confirmedAt)}</span>
    {pending && campaignStatus && paymentRestrictions[campaignStatus] && <span>{paymentRestrictions[campaignStatus]}</span>}
    {canContinue && <Link href={`/chien-dich/${row.campaignId}?tham-gia=ung-ho&donation=${row.id}`}>{t("Tiếp tục xác nhận thanh toán")}</Link>}
    <Link href={`/chien-dich/${row.campaignId}`}>Mở chiến dịch</Link>
  </div>;
}

function Payments() {
  const { locale, t } = useLocale();
  const money = useActivityList<Payment>("/api/donations/me");
  const goods = useActivityList<Pledge>(pledgePath);
  const [payment, setPayment] = useState<Payment>();
  const pendingRows = money.rows.filter(row => paymentRowState(row.status, row.expiresAt).pending);
  const paymentCampaigns = useParticipationCampaigns(pendingRows);
  const detailUsesPage = payment && pendingRows.some(row => row.campaignId === payment.campaignId);
  const paymentDetailCampaign = useParticipationCampaigns(
    payment && !detailUsesPage && paymentRowState(payment.status, payment.expiresAt).pending ? [payment] : []);
  const paymentDetailStatus = payment
    ? (detailUsesPage ? paymentCampaigns : paymentDetailCampaign).campaigns[payment.campaignId]?.status : undefined;
  const [pledge, setPledge] = useState<Pledge>();
  const [point, setPoint] = useState<InKindPoint>();
  const [campaignState, setCampaignState] = useState<{ id: string; lifecycle?: CampaignLifecycle | null }>();
  const [date, setDate] = useState("");
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detailError, setDetailError] = useState("");
  const scheduled = pledge?.status === "APPROVED" && pledge.scheduledAt && Date.parse(pledge.expiresAt || "") > Date.now();
  const rescheduleRequired = pledge?.status === "RESCHEDULE_REQUIRED";
  const canEditAppointment = !!scheduled || rescheduleRequired;
  const campaignId = pledge?.campaignId;
  const lifecycle = campaignState?.id === campaignId ? campaignState?.lifecycle : undefined;
  const allowAppointment = point?.id === campaignId && campaignId != null;
  const timezone = point?.timezone ?? defaultReceivingTimezone;

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams(window.location.search);
    const report = (error: Error) => {
      if (controller.signal.aborted) return;
      setDetailError(error instanceof ApiError && error.status === 404
        ? t("This confirmation is not available in the signed-in Give-AID account. Sign in with the account that received this email.")
        : error.message);
    };
    const paymentId = query.get("payment"), pledgeId = query.get("pledge");
    if (paymentId) api<Payment>("/api/donations/" + encodeURIComponent(paymentId), { signal: controller.signal }).then(setPayment).catch(report);
    if (pledgeId) api<Pledge>(pledgePath + "/" + encodeURIComponent(pledgeId), { signal: controller.signal }).then(setPledge).catch(report);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setPoint(undefined);
    if (!campaignId) return;
    const controller = new AbortController();
    api<{ lifecycle?: CampaignLifecycle | null }>(`/api/campaigns/${campaignId}`, { signal: controller.signal })
      .then(({ lifecycle }) => setCampaignState({ id: campaignId, lifecycle })).catch(() => {});
    api<InKindPoint>(`/api/donations/campaigns/${campaignId}/in-kind/point`, { signal: controller.signal })
      .then(setPoint).catch(() => {});
    return () => controller.abort();
  }, [campaignId]);

  async function update(change: boolean, event?: FormEvent) {
    event?.preventDefault();
    if (!pledge || busy || (!change && !await confirmAction(t("Bạn muốn hủy phần hiện vật chưa giao?"), true))) return;
    setBusy(true);
    setDetailError("");
    try {
      setPledge(await api<Pledge>("/api/donations/in-kind/appointments/" + pledge.id, {
        method: change ? "PUT" : "DELETE", body: change ? JSON.stringify({ scheduledAt: appointmentTime(date, timezone) }) : undefined,
      }));
      toast.success(change ? "Đã đổi lịch giao hiện vật" : "Đã hủy lịch giao hiện vật");
      setEdit(false);
      goods.reload();
    } catch (reason) {
      setDetailError((reason as Error).message);
      try { setPledge(await api<Pledge>(pledgePath + "/" + pledge.id)); goods.reload(); } catch { /* Keep the server message. */ }
    } finally { setBusy(false); }
  }

  return <div className={styles.accountSubpage}>
    <header className={`${styles.accountPageHeading} ${styles.activityHero}`}><h1>Ủng hộ của tôi</h1>
      <p>Theo dõi hồ sơ ủng hộ, lịch giao và số hiện vật được tiếp nhận.</p></header>
    {detailError && <p role="alert">{detailError}</p>}
    {(paymentCampaigns.error || paymentDetailCampaign.error) && <p role="status">
      Chưa kiểm tra được trạng thái chiến dịch cho giao dịch đang chờ.{" "}
      <button type="button" onClick={() => { paymentCampaigns.reload(); paymentDetailCampaign.reload(); }}>Thử lại</button>
    </p>}
    {payment && <ActivityList title="Giao dịch từ thông báo"><PaymentRow row={payment} campaignStatus={paymentDetailStatus} /></ActivityList>}
    <ActivityList title="Ủng hộ tiền">
      {money.error && <p role="alert">{money.error} <button onClick={money.reload}>Tải lại</button></p>}
      {money.loading ? <p role="status">Đang tải giao dịch…</p> : !money.error && money.rows.length === 0 &&
        <p>Chưa có giao dịch trên trang này. <Link href="/chien-dich">Xem chiến dịch</Link></p>}
      {money.rows.filter((row) => row.id !== payment?.id).map((row) =>
        <PaymentRow key={row.id} row={row} campaignStatus={paymentCampaigns.campaigns[row.campaignId]?.status} />)}
      <ActivityPager page={money.page} next={money.rows.length === 20} disabled={money.loading} onChange={money.setPage} />
    </ActivityList>
    <ActivityList title="Ủng hộ hiện vật">
      {goods.error && <p role="alert">{goods.error} <button onClick={goods.reload}>Tải lại</button></p>}
      {goods.loading ? <p role="status">Đang tải lịch giao…</p> : !goods.error && goods.rows.length === 0 && <p>Chưa có lịch giao trên trang này.</p>}
      {goods.rows.map((row) => <div key={row.id} data-active={pledge?.id === row.id}><strong>{row.targetName}</strong>
        <StatusPill tone={pledgeTone(row.status)}>{t(statuses[row.status] ?? row.status)}</StatusPill>
        <span>Đã nhận {row.receivedQuantity}/{row.quantity} {row.unit}</span>
        {row.scheduledAt && <span>{row.status === "RESCHEDULE_REQUIRED" ? "Lịch giao cũ" : "Lịch giao"} {historyTime(row.scheduledAt)}</span>}
        <button type="button" aria-expanded={pledge?.id === row.id} aria-controls="pledge-detail" disabled={busy}
          onClick={() => { setPledge(row); setEdit(false); setDetailError(""); }}>Xem lịch giao</button>
      </div>)}
      <ActivityPager page={goods.page} next={goods.rows.length === 20} disabled={goods.loading || busy} onChange={goods.setPage} />
    </ActivityList>
    {pledge && <ActivityList id="pledge-detail" title={pledge.targetName}>
      <p><StatusPill tone={pledgeTone(pledge.status)}>{t(statuses[pledge.status] ?? pledge.status)}</StatusPill></p>
      {["APPROVED", "RECEIVED"].includes(pledge.status) &&
        <ProcessSteps labels={pledgeSteps} current={pledge.receivedQuantity > 0 ? 2 : 1} finished={pledge.status === "RECEIVED"} />}
      <p><strong>Đã nhận {pledge.receivedQuantity}/{pledge.quantity} {pledge.unit}</strong></p>
      <ProgressTrack limit={pledge.quantity} segments={[{ value: pledge.receivedQuantity, tone: "positive" }]}
        label={`Đã thực nhận ${pledge.receivedQuantity} trên ${pledge.quantity} ${pledge.unit}`} />
      <div>
        {pledge.completedAt && <span>Hoàn tất {historyTime(pledge.completedAt)}</span>}
        {pledge.scheduledAt && <span>{rescheduleRequired ? "Lịch giao cũ" : "Lịch giao"} {displayReceivingTime(pledge.scheduledAt, timezone, locale)} ({timezone})</span>}
        {rescheduleRequired && allowAppointment && <p>Chiến dịch đã đổi lịch. Hãy chọn lại giờ cho phần hiện vật chưa giao.</p>}
        {point && <span>{[point.address, point.receivingHours, point.contact].filter(Boolean).join(" · ")}</span>}
        {lifecycle?.status === "POSTPONED" && <p>Lịch giao đang tạm dừng vì chiến dịch hoãn.</p>}
        {lifecycle?.status === "CANCELLED" && <p>Chiến dịch đã hủy. Lịch này được giữ để tra cứu.</p>}
        {scheduled && allowAppointment && <InKindAppointmentCode id={pledge.id} />}
        <Link href={`/chien-dich/${pledge.campaignId}`}>Mở chiến dịch</Link>
        {canEditAppointment && allowAppointment && <button disabled={busy} onClick={() => { setEdit(!edit); setDate(""); }}>
          {rescheduleRequired ? "Chọn lịch mới" : "Đổi lịch"}
        </button>}
        {(canEditAppointment || pledge.status === "PENDING") && <button disabled={busy} onClick={() => void update(false)}>Hủy lịch</button>}
      </div>
      {edit && canEditAppointment && allowAppointment && <form onSubmit={(event) => void update(true, event)}>
        <label>Ngày giờ giao theo giờ điểm nhận ({timezone})
          <input type="datetime-local" value={date} min={point?.opensOn ? point.opensOn + "T00:00" : undefined}
            max={point?.closesOn ? point.closesOn + "T23:59" : undefined}
            onChange={(event) => setDate(event.target.value)} required />
        </label>
        <button disabled={busy}>Lưu lịch mới</button>
      </form>}
    </ActivityList>}
  </div>;
}

export default function AccountPaymentsScreen() {
  return <Protected><Payments /></Protected>;
}
