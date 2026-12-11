export type PublicOrganization = {
  id: string;
  name: string;
  type: string;
  province: string;
  mission: string;
  status: "ACTIVE" | "PAST";
};
export const organizationTypes: Record<string, string> = {
  NGO: "Tổ chức phi chính phủ",
  CHARITY: "Tổ chức từ thiện",
  FOUNDATION: "Quỹ xã hội / từ thiện",
  ASSOCIATION: "Hiệp hội",
  SOCIAL_ENTERPRISE: "Doanh nghiệp xã hội",
};
