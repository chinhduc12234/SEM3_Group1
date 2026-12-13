import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import type { ParticipationCampaignStatus } from "./participationTracking";

export const registrationEndpoint = "/api/volunteers/me/registrations";
export const participationPath = "/account/participation";

export type Offer = {
  id: string; groupId: string; status: string; confirmBy: string | null; confirmedAt: string | null;
};
export type RegistrationProfile = {
  fullName: string; email: string; phoneNumber: string; dateOfBirth: string | null; occupation: string | null;
  skills: string | null; experience: string | null; motivation: string | null; emergencyContactName: string | null;
  emergencyContactPhone: string | null; availableDates: string[] | null; commitsToAllDays: boolean; preferredGroupIds: string[];
};
export type Registration = {
  id: string; campaignId: string; status: string; note: string | null; submittedAt: string; offers: Offer[];
  profile?: RegistrationProfile;
};

export const statuses: Record<string, string> = {
  SUBMITTED: "Đã gửi", UNDER_REVIEW: "Đang xét duyệt", APPROVED: "Đã được xếp ca",
  WAITLISTED: "Danh sách chờ", REJECTED: "Từ chối",
  ASSIGNED: "Chờ phản hồi", ACCEPTED: "Đã nhận việc", IN_PROGRESS: "Đang thực hiện",
  DECLINED: "Đã báo vướng mắc", COMPLETED: "Đã hoàn thành", CANCELLED: "Đã hủy",
};

export const statusTone = (status: string) => ["APPROVED", "ACCEPTED", "COMPLETED"].includes(status) ? "positive" :
  ["UNDER_REVIEW", "WAITLISTED", "ASSIGNED", "DECLINED"].includes(status) ? "warning" : status === "REJECTED" ? "danger" : "neutral";

export function useActivityCampaigns(rows: readonly { campaignId: string }[]) {
  const [campaigns, setCampaigns] = useState<Record<string, string>>({});
  useEffect(() => {
    const controller = new AbortController();
    for (const id of new Set(rows.map((row) => row.campaignId))) {
      api<{ title: string }>(`/api/campaigns/${encodeURIComponent(id)}`, { signal: controller.signal })
        .then(({ title }) => {
          if (!controller.signal.aborted && title) setCampaigns((current) => ({ ...current, [id]: title }));
        })
        .catch(() => { /* Keep the activity visible when campaign details are unavailable. */ });
    }
    return () => controller.abort();
  }, [rows]);
  return campaigns;
}


type ParticipationCampaign = { id: string; title: string; status: ParticipationCampaignStatus };

export function useParticipationCampaigns(rows: readonly { campaignId: string }[]) {
  const ids = [...new Set(rows.map(row => row.campaignId))].sort();
  const query = new URLSearchParams(ids.map(id => ["id", id])).toString();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    query: string; revision: number; campaigns: Record<string, ParticipationCampaign>; error: boolean;
  }>();

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const { signal } = controller;
    api<ParticipationCampaign[]>(`/api/campaigns/participation-summaries?${query}`, { signal })
      .then(rows => {
        if (signal.aborted) return;
        setResult({ query, revision, campaigns: Object.fromEntries(rows.map(row => [row.id, row])), error: false });
      })
      .catch(() => {
        if (!signal.aborted) setResult({ query, revision, campaigns: {}, error: true });
      });
    return () => controller.abort();
  }, [query, revision]);

  const current = result?.query === query && result.revision === revision ? result : undefined;
  return {
    campaigns: current?.campaigns ?? {},
    error: current?.error ?? false,
    loading: Boolean(query && !current),
    reload: () => setRevision(value => value + 1),
  };
}
