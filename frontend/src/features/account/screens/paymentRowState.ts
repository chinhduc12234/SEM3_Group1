import type { ParticipationCampaignStatus } from "../participation/participationTracking";

export function paymentRowState(status: string, expiresAt: string,
  campaignStatus?: ParticipationCampaignStatus, now = Date.now()) {
  const awaitingPayment = status === "PENDING" || status === "OTP_PENDING";
  const pending = awaitingPayment && Date.parse(expiresAt) > now;
  return {
    status: awaitingPayment && !pending ? "EXPIRED" : status,
    pending,
    canContinue: pending && campaignStatus === "ACTIVE",
  };
}
