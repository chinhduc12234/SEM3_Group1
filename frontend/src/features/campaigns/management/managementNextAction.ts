type Roles = { owner: boolean; manager: boolean; assigned: boolean; own: boolean };

export function managementNextAction(status: string, roles: Roles, legacy: boolean) {
  const { owner, manager, assigned, own } = roles;
  switch (status) {
    case "PENDING_REVIEW":
    case "PENDING_CONCEPT_APPROVAL":
      return owner && !own ? { suffix: "/workflow", label: "Xét duyệt ý tưởng" } : undefined;
    case "CONCEPT_APPROVED":
      return owner ? { suffix: "/workflow", label: "Phân công phụ trách" } : undefined;
    case "PLANNING":
      if (owner) return { suffix: "/workflow", label: "Phân công và kiểm tra kế hoạch" };
      return manager && assigned ? { suffix: "/workflow", label: "Rà soát và gửi duyệt" } : undefined;
    case "PENDING_FINAL_REVIEW":
      return owner ? { suffix: "/workflow", label: "Xem và duyệt kế hoạch" } : undefined;
    case "FINAL_APPROVED":
      return owner ? { suffix: "/workflow", label: "Mở bước công bố" } : undefined;
    case "FINAL_REJECTED":
      return owner || (manager && assigned) ? { suffix: "/workflow", label: "Xem lý do từ chối" } : undefined;
    case "PUBLISHED":
      return !legacy && (owner || (manager && assigned))
        ? { suffix: "/readiness", label: "Điều hành chương trình" } : undefined;
  }
}
