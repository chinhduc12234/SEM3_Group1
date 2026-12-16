export const feedbackCategories: Record<string, string> = {
  SERVICE: "Trải nghiệm", VOLUNTEERING: "Tình nguyện", DONATION: "Ủng hộ", CONDUCT: "Ứng xử", OTHER: "Khác",
};
export const feedbackStates: Record<string, string> = {
  NEW: "Mới tiếp nhận", IN_PROGRESS: "Đang xử lý", RESOLVED: "Đã xử lý",
};
export type Feedback = {
  id: string; category: string; subject: string; description: string; state: string; resolution: string | null;
  assignedTo: string | null; createdAt: string; updatedAt: string; version: string;
};
