import AccountParticipationScreen from "@/features/account/participation/AccountParticipationScreen";
import { readParticipationFilter } from "@/features/account/participation/participationTracking";

export default async function AccountParticipationPage({ searchParams }: {
  searchParams: Promise<{ campaignId?: string | string[]; stage?: string | string[] }>;
}) {
  const { campaignId, stage } = await searchParams;
  return <AccountParticipationScreen campaignFilter={typeof campaignId === "string" ? campaignId : undefined}
    stage={readParticipationFilter(stage)} />;
}
