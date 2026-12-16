export const participationFilters = {
  WAITING: "Đang chờ",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
} as const;

export type ParticipationFilter = keyof typeof participationFilters;
export type ParticipationCampaignStatus = "ACTIVE" | "POSTPONED" | "CANCELLED" | "CLOSED" | "SUSPENDED" | "TERMINATED";

export function readParticipationFilter(value: unknown): ParticipationFilter | undefined {
  return typeof value === "string" && Object.hasOwn(participationFilters, value)
    ? value as ParticipationFilter : undefined;
}

const steps = {
  SUBMITTED: { label: "Đã gửi hồ sơ", description: "Chờ ban tổ chức tiếp nhận và xét duyệt.", tone: "neutral" },
  UNDER_REVIEW: { label: "Đang xét duyệt", description: "Theo dõi hồ sơ và thông báo để biết kết quả.", tone: "warning" },
  WAITLISTED: { label: "Trong danh sách chờ", description: "Theo dõi thông báo nếu ban tổ chức xếp được ca cho bạn.", tone: "warning" },
  REJECTED: { label: "Hồ sơ bị từ chối", description: "Xem phản hồi của ban tổ chức trong chi tiết hồ sơ.", tone: "danger" },
  POSTPONED: { label: "Chiến dịch tạm hoãn", description: "Theo dõi thông báo của ban tổ chức trước khi đến điểm tập trung.", tone: "warning" },
  CANCELLED: { label: "Chiến dịch đã hủy", description: "Bạn có thể mở lại hồ sơ và tra cứu lịch nhóm đã được ghi nhận.", tone: "danger" },
  SUSPENDED: { label: "Chiến dịch đang tạm dừng", description: "Theo dõi thông báo của ban tổ chức trước khi đến điểm tập trung.", tone: "warning" },
  TERMINATED: { label: "Chiến dịch đã kết thúc sớm", description: "Bạn có thể mở lại hồ sơ và tra cứu lịch nhóm đã được ghi nhận.", tone: "neutral" },
  CLOSED: { label: "Chiến dịch đã kết thúc", description: "Bạn có thể xem kết quả công khai của chiến dịch.", tone: "neutral" },
  CONFIRMED: { label: "Đã xác nhận ca", description: "Xem lịch nhóm để biết giờ và địa điểm tập trung.", tone: "positive" },
  OFFERED: { label: "Đang cập nhật ca", description: "Tải lại hồ sơ sau để xem trạng thái xếp ca mới nhất.", tone: "warning" },
  NO_ACTIVE_SLOT: { label: "Chưa có ca hiệu lực", description: "Theo dõi hồ sơ hoặc liên hệ ban tổ chức để biết việc xếp ca.", tone: "warning" },
  CAMPAIGN_UNAVAILABLE: { label: "Chưa có thông tin chiến dịch", description: "Tải lại để kiểm tra trạng thái chiến dịch và lịch nhóm.", tone: "neutral" },
  UNKNOWN: { label: "Theo dõi hồ sơ", description: "Xem chi tiết hồ sơ để biết thông tin mới nhất.", tone: "neutral" },
} as const;

export function participationNextStep(registration: { status: string; offers: readonly { status: string }[] },
  campaignStatus: ParticipationCampaignStatus | undefined) {
  const step = (key: keyof typeof steps) => ({ key, ...steps[key] });
  if (campaignStatus && campaignStatus !== "ACTIVE") return step(campaignStatus);

  switch (registration.status) {
    case "SUBMITTED":
    case "UNDER_REVIEW":
    case "WAITLISTED":
    case "REJECTED":
      return step(registration.status);
    case "APPROVED":
      if (!campaignStatus) return step("CAMPAIGN_UNAVAILABLE");
      if (registration.offers.some(offer => offer.status === "CONFIRMED")) return step("CONFIRMED");
      return step(registration.offers.some(offer => offer.status === "OFFERED") ? "OFFERED" : "NO_ACTIVE_SLOT");
    default:
      return step("UNKNOWN");
  }
}
