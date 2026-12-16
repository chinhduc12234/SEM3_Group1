import { campaignStatuses } from "@/features/campaigns/types/campaigns";
import { useLocale } from "@/shared/i18n/LocaleProvider";
import { StatusPill } from "@/shared/ui/StatusVisuals";

export const campaignStageLabels: Record<string, string> = {
  ...campaignStatuses,
  CONCEPT_APPROVED: "Đã duyệt ý tưởng, chờ phân công",
  PLANNING: "Đã phân công, đang lập kế hoạch",
  RECRUITING: "Đang huy động",
  RUNNING: "Đang diễn ra",
  SUSPENDED: "Đang tạm dừng",
  SUMMARIZING: "Hoàn thành hoạt động, đang tổng kết",
  CLOSEOUT_REVIEW: "Chờ duyệt tổng kết",
  CLOSED: "Đã kết thúc",
};

export default function CampaignStage({ status, managementStage }: { status: string; managementStage?: string | null }) {
  const { t } = useLocale();
  const stage = managementStage ?? status;
  const tone = stage === "CLOSED" ? "positive"
    : stage === "DRAFT" ? "neutral"
    : stage.includes("REJECTED") || stage === "REJECTED" ? "danger"
    : stage.startsWith("PENDING") || stage === "NEEDS_REVISION" || stage === "CLOSEOUT_REVIEW" ? "warning"
    : "info";
  return <StatusPill tone={tone}>{t(campaignStageLabels[stage] ?? stage)}</StatusPill>;
}
